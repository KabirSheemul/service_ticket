import type { Prisma, ProductCategory, TicketStatus } from "@prisma/client";
import { Prisma as PrismaNs } from "@prisma/client";
import { z } from "zod";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, mul, round2, sub } from "../../lib/money.js";
import { can, type Role } from "../../lib/rbac.js";
import {
  addTicketItemTx,
  getTicketBilling,
  recalculateAndSave,
} from "../billing/service.js";
import { getPolicies } from "../settings/service.js";

function isDecimalString(value: string): boolean {
  try {
    const amount = new PrismaNs.Decimal(value);
    return amount.isFinite();
  } catch {
    return false;
  }
}

const decimalString = z
  .string()
  .trim()
  .min(1)
  .refine(isDecimalString, "Invalid decimal amount");

const positiveQty = decimalString.refine((value) => new PrismaNs.Decimal(value).gt(0), {
  message: "Quantity must be greater than zero",
});

const moneyField = decimalString;

export const issuePartBodySchema = z.object({
  productId: z.string().uuid(),
  qty: positiveQty,
  unitPrice: moneyField.optional(),
});

export const returnPartBodySchema = z.object({
  itemId: z.string().uuid(),
  qty: positiveQty,
});

export type IssuePartBody = z.infer<typeof issuePartBodySchema>;
export type ReturnPartBody = z.infer<typeof returnPartBodySchema>;

function formatMoney(value: Prisma.Decimal): string {
  return round2(value).toFixed(2);
}

function closedStatuses(): TicketStatus[] {
  return ["DELIVERED", "CANCELLED"];
}

function assertCanEditBilling(actor: SessionPayload, status: TicketStatus): void {
  const role = actor.user.role as Role;
  if (closedStatuses().includes(status)) {
    if (!can(role, "ticket.billing.edit_closed")) {
      fail("FORBIDDEN", "You do not have permission", 403);
    }
    return;
  }
  if (!can(role, "ticket.billing.edit_open")) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }
}

function itemTypeForCategory(category: ProductCategory): "PART" | "SOFTWARE_SERVICE" | "PRODUCT" {
  if (category === "SOFTWARE_CREDIT") return "SOFTWARE_SERVICE";
  if (category === "ACCESSORY") return "PRODUCT";
  return "PART";
}

async function bumpTicketVersion(
  tx: Prisma.TransactionClient,
  shopId: string,
  ticketId: string,
): Promise<void> {
  await tx.ticket.updateMany({
    where: { id: ticketId, shopId, deletedAt: null },
    data: { version: { increment: 1 } },
  });
}

export async function issuePart(
  actor: SessionPayload,
  ticketId: string,
  input: IssuePartBody,
): Promise<Awaited<ReturnType<typeof getTicketBilling>>> {
  const shopId = actor.shop.id;
  const qty = round2(input.qty);
  const policies = await getPolicies(shopId);

  await db.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: input.productId, shopId, deletedAt: null },
    });
    if (!product) {
      fail("NOT_FOUND", "Product not found", 404);
    }

    if (policies.stockDeductOn === "ON_ADD" && sub(product.stockQty, qty).isNegative()) {
      fail("BAD_STATE", "Insufficient stock", 409);
    }

    const unitPrice = round2(input.unitPrice ?? product.sellPrice);
    const unitCost = round2(product.costPrice);
    const itemType = itemTypeForCategory(product.category);

    await addTicketItemTx(tx, actor, ticketId, {
      itemType,
      description: product.name,
      qty: formatMoney(qty),
      unitPrice: formatMoney(unitPrice),
      unitCost: formatMoney(unitCost),
      productId: product.id,
    });

    const line = await tx.ticketItem.findFirst({
      where: { ticketId, shopId, productId: product.id },
      orderBy: { createdAt: "desc" },
    });
    if (line) {
      await tx.ticketItem.update({
        where: { id: line.id },
        data: { unitCost },
      });
    }

    if (policies.stockDeductOn === "ON_ADD") {
      await tx.product.update({
        where: { id: product.id },
        data: { stockQty: sub(product.stockQty, qty) },
      });
      await tx.stockMovement.create({
        data: {
          shopId,
          productId: product.id,
          movementType: "ISSUE_TO_TICKET",
          qty: qty.negated(),
          ticketId,
          createdById: actor.user.id,
        },
      });
    } else {
      // ON_DELIVER: delivery-time stock deduction is not implemented in Phase 1.
    }

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "STOCK_ISSUED",
      entityType: "product",
      entityId: product.id,
      ticketId,
      summary: `${formatMoney(qty)} ${product.sku}`,
    });
  });

  return getTicketBilling(actor, ticketId);
}

export async function returnPart(
  actor: SessionPayload,
  ticketId: string,
  input: ReturnPartBody,
): Promise<Awaited<ReturnType<typeof getTicketBilling>>> {
  const shopId = actor.shop.id;
  const returnQty = round2(input.qty);
  const policies = await getPolicies(shopId);

  await db.$transaction(async (tx) => {
    const item = await tx.ticketItem.findFirst({
      where: { id: input.itemId, shopId, ticketId },
      include: { ticket: true },
    });
    if (!item || item.ticket.deletedAt !== null) {
      fail("NOT_FOUND", "Line item not found", 404);
    }
    assertCanEditBilling(actor, item.ticket.status);

    if (!item.productId) {
      fail("BAD_STATE", "Line is not tied to a product", 409);
    }

    const lineQty = round2(item.qty);
    if (returnQty.gt(lineQty)) {
      fail("VALIDATION", "Return quantity exceeds line quantity", 400);
    }

    await bumpTicketVersion(tx, shopId, ticketId);

    const newQty = sub(lineQty, returnQty);
    if (newQty.isZero()) {
      await tx.ticketItem.delete({ where: { id: item.id } });
    } else {
      await tx.ticketItem.update({
        where: { id: item.id },
        data: {
          qty: newQty,
          lineTotal: round2(mul(newQty, item.unitPrice)),
        },
      });
    }

    if (policies.stockDeductOn === "ON_ADD") {
      const product = await tx.product.findFirstOrThrow({
        where: { id: item.productId, shopId, deletedAt: null },
      });
      await tx.product.update({
        where: { id: product.id },
        data: { stockQty: add(product.stockQty, returnQty) },
      });
      await tx.stockMovement.create({
        data: {
          shopId,
          productId: product.id,
          movementType: "RETURN_FROM_TICKET",
          qty: returnQty,
          ticketId,
          createdById: actor.user.id,
        },
      });
    }

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "STOCK_RETURNED",
      entityType: "ticket_item",
      entityId: item.id,
      ticketId,
      summary: formatMoney(returnQty),
    });

    await recalculateAndSave(tx, ticketId);
  });

  return getTicketBilling(actor, ticketId);
}