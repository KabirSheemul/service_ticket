import type { Prisma, Ticket, TicketItem, TicketStatus } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import { type SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, mul, recalculateTicketMoney, round2 } from "../../lib/money.js";
import { can, type Role } from "../../lib/rbac.js";
import type {
  AddTicketItemBody,
  SetDiscountBody,
  UpdateTicketItemBody,
} from "./schemas.js";

export type BillingItemDto = {
  id: string;
  itemType: string;
  description: string;
  qty: string;
  unitPrice: string;
  lineTotal: string;
  productId: string | null;
  unitCost?: string;
};

export type BillingSnapshot = {
  status: string;
  items: BillingItemDto[];
  discount: string;
  discountReason: string | null;
  subtotal: string;
  netPayable: string;
  paidTotal: string;
  dueTotal: string;
  paymentStatus: string;
  version: number;
};

function moneyString(value: Prisma.Decimal): string {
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

function resolveUnitCost(
  actor: SessionPayload,
  unitCost: string | undefined,
): Prisma.Decimal {
  const role = actor.user.role as Role;
  if (!can(role, "product.view_cost")) {
    return round2(0);
  }
  return round2(unitCost ?? 0);
}

function itemAuditSnapshot(item: TicketItem): Prisma.InputJsonObject {
  return {
    id: item.id,
    itemType: item.itemType,
    description: item.description,
    qty: moneyString(item.qty),
    unitPrice: moneyString(item.unitPrice),
    lineTotal: moneyString(item.lineTotal),
    productId: item.productId,
    unitCost: moneyString(item.unitCost),
  };
}

function toItemDto(item: TicketItem, includeCost: boolean): BillingItemDto {
  const dto: BillingItemDto = {
    id: item.id,
    itemType: item.itemType,
    description: item.description,
    qty: moneyString(item.qty),
    unitPrice: moneyString(item.unitPrice),
    lineTotal: moneyString(item.lineTotal),
    productId: item.productId,
  };
  if (includeCost) {
    dto.unitCost = moneyString(item.unitCost);
  }
  return dto;
}

function toBillingSnapshot(
  ticket: Ticket,
  items: TicketItem[],
  actor: SessionPayload,
): BillingSnapshot {
  const includeCost = can(actor.user.role as Role, "product.view_cost");
  return {
    status: ticket.status,
    items: items.map((item) => toItemDto(item, includeCost)),
    discount: moneyString(ticket.discountAmount),
    discountReason: ticket.discountReason,
    subtotal: moneyString(ticket.subtotal),
    netPayable: moneyString(ticket.netPayable),
    paidTotal: moneyString(ticket.paidTotal),
    dueTotal: moneyString(ticket.dueTotal),
    paymentStatus: ticket.paymentStatus,
    version: ticket.version,
  };
}

async function assertProductInShop(
  tx: Prisma.TransactionClient,
  shopId: string,
  productId: string,
): Promise<void> {
  const product = await tx.product.findFirst({
    where: { id: productId, shopId, deletedAt: null },
  });
  if (!product) {
    fail("NOT_FOUND", "Product not found", 404);
  }
}

async function loadTicketRow(
  shopId: string,
  ticketId: string,
): Promise<Ticket> {
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, shopId, deletedAt: null },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
  return ticket;
}

async function loadTicketInTx(
  tx: Prisma.TransactionClient,
  shopId: string,
  ticketId: string,
): Promise<Ticket> {
  const ticket = await tx.ticket.findFirst({
    where: { id: ticketId, shopId, deletedAt: null },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
  return ticket;
}

async function bumpTicketVersion(
  tx: Prisma.TransactionClient,
  shopId: string,
  ticketId: string,
): Promise<Ticket> {
  const ticket = await loadTicketInTx(tx, shopId, ticketId);
  const updated = await tx.ticket.update({
    where: { id: ticket.id },
    data: { version: { increment: 1 } },
  });
  return updated;
}

async function loadTicketByIdInTx(
  tx: Prisma.TransactionClient,
  ticketId: string,
): Promise<Ticket> {
  const ticket = await tx.ticket.findFirst({
    where: { id: ticketId, deletedAt: null },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
  return ticket;
}

export async function recalculateAndSave(
  tx: Prisma.TransactionClient,
  ticketId: string,
): Promise<Ticket> {
  const ticket = await loadTicketByIdInTx(tx, ticketId);
  const shopId = ticket.shopId;
  const items = await tx.ticketItem.findMany({
    where: { ticketId, shopId },
    orderBy: { createdAt: "asc" },
  });
  const payments = await tx.payment.findMany({
    where: { ticketId, shopId },
  });

  const subtotal = round2(
    items.reduce((sum, row) => add(sum, row.lineTotal), round2(0)),
  );
  let discount = round2(ticket.discountAmount);
  if (discount.gt(subtotal)) {
    discount = subtotal;
  }

  const totals = recalculateTicketMoney({
    items: items.map((row) => ({ lineTotal: row.lineTotal })),
    discount,
    payments: payments.map((row) => ({
      amount: row.amount,
      type: row.entryType,
      voided: row.voidedAt !== null,
    })),
  });

  return tx.ticket.update({
    where: { id: ticketId },
    data: {
      subtotal: totals.subtotal,
      discountAmount: discount,
      netPayable: totals.netPayable,
      paidTotal: totals.paidTotal,
      dueTotal: totals.dueTotal,
      paymentStatus: totals.paymentStatus,
    },
  });
}

async function billingSnapshotInTx(
  tx: Prisma.TransactionClient,
  shopId: string,
  ticketId: string,
  actor: SessionPayload,
): Promise<BillingSnapshot> {
  const ticket = await loadTicketInTx(tx, shopId, ticketId);
  const items = await tx.ticketItem.findMany({
    where: { ticketId, shopId },
    orderBy: { createdAt: "asc" },
  });
  return toBillingSnapshot(ticket, items, actor);
}

export async function getTicketBilling(
  actor: SessionPayload,
  ticketId: string,
): Promise<BillingSnapshot> {
  const shopId = actor.shop.id;
  const ticket = await loadTicketRow(shopId, ticketId);
  const items = await db.ticketItem.findMany({
    where: { ticketId, shopId },
    orderBy: { createdAt: "asc" },
  });
  return toBillingSnapshot(ticket, items, actor);
}

export async function addTicketItemTx(
  tx: Prisma.TransactionClient,
  actor: SessionPayload,
  ticketId: string,
  input: AddTicketItemBody,
): Promise<BillingSnapshot> {
  const shopId = actor.shop.id;
  const existing = await loadTicketInTx(tx, shopId, ticketId);
  assertCanEditBilling(actor, existing.status);

  if (input.productId) {
    await assertProductInShop(tx, shopId, input.productId);
  }

  const lineTotal = round2(mul(input.qty, input.unitPrice));
  const unitCost = resolveUnitCost(actor, input.unitCost);

  await bumpTicketVersion(tx, shopId, ticketId);

  const created = await tx.ticketItem.create({
    data: {
      shopId,
      ticketId,
      itemType: input.itemType,
      productId: input.productId ?? null,
      description: input.description,
      qty: input.qty,
      unitPrice: input.unitPrice,
      unitCost,
      lineTotal,
      createdById: actor.user.id,
    },
  });

  await writeAudit(tx, {
    shopId,
    actorUserId: actor.user.id,
    action: "ITEM_ADDED",
    entityType: "ticket_item",
    entityId: created.id,
    ticketId,
    after: itemAuditSnapshot(created),
  });

  await recalculateAndSave(tx, ticketId);
  return billingSnapshotInTx(tx, shopId, ticketId, actor);
}

export async function addTicketItem(
  actor: SessionPayload,
  ticketId: string,
  input: AddTicketItemBody,
): Promise<BillingSnapshot> {
  return db.$transaction((tx) => addTicketItemTx(tx, actor, ticketId, input));
}

async function loadItemForEdit(
  shopId: string,
  itemId: string,
): Promise<TicketItem & { ticket: Ticket }> {
  const item = await db.ticketItem.findFirst({
    where: { id: itemId, shopId },
    include: { ticket: true },
  });
  if (!item || item.ticket.deletedAt !== null) {
    fail("NOT_FOUND", "Line item not found", 404);
  }
  return item;
}

export async function updateTicketItem(
  actor: SessionPayload,
  itemId: string,
  input: UpdateTicketItemBody,
): Promise<BillingSnapshot> {
  const shopId = actor.shop.id;
  const preview = await loadItemForEdit(shopId, itemId);
  assertCanEditBilling(actor, preview.ticket.status);

  return db.$transaction(async (tx) => {
    await bumpTicketVersion(tx, shopId, preview.ticketId);

    const existing = await tx.ticketItem.findFirst({
      where: { id: itemId, shopId },
      include: { ticket: true },
    });
    if (!existing || existing.ticket.deletedAt !== null) {
      fail("NOT_FOUND", "Line item not found", 404);
    }

    const before = itemAuditSnapshot(existing);

    if (input.productId) {
      await assertProductInShop(tx, shopId, input.productId);
    }

    const qty = input.qty ?? existing.qty;
    const unitPrice = input.unitPrice ?? existing.unitPrice;
    const lineTotal = round2(mul(qty, unitPrice));

    let unitCost = existing.unitCost;
    if (input.unitCost !== undefined) {
      unitCost = resolveUnitCost(actor, input.unitCost);
    }

    const updated = await tx.ticketItem.update({
      where: { id: itemId },
      data: {
        itemType: input.itemType,
        description: input.description,
        qty: input.qty,
        unitPrice: input.unitPrice,
        productId: input.productId,
        unitCost,
        lineTotal,
      },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "ITEM_ADDED",
      entityType: "ticket_item",
      entityId: updated.id,
      ticketId: existing.ticketId,
      before,
      after: itemAuditSnapshot(updated),
    });

    await recalculateAndSave(tx, existing.ticketId);
    return billingSnapshotInTx(tx, shopId, existing.ticketId, actor);
  });
}

export async function removeTicketItem(
  actor: SessionPayload,
  itemId: string,
): Promise<BillingSnapshot> {
  const shopId = actor.shop.id;
  const existing = await loadItemForEdit(shopId, itemId);
  assertCanEditBilling(actor, existing.ticket.status);

  return db.$transaction(async (tx) => {
    const before = itemAuditSnapshot(existing);
    await bumpTicketVersion(tx, shopId, existing.ticketId);
    await tx.ticketItem.delete({ where: { id: itemId } });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "ITEM_REMOVED",
      entityType: "ticket_item",
      entityId: itemId,
      ticketId: existing.ticketId,
      before,
    });

    await recalculateAndSave(tx, existing.ticketId);
    return billingSnapshotInTx(tx, shopId, existing.ticketId, actor);
  });
}

export async function setDiscount(
  actor: SessionPayload,
  ticketId: string,
  input: SetDiscountBody,
): Promise<BillingSnapshot> {
  const shopId = actor.shop.id;
  const existing = await loadTicketRow(shopId, ticketId);
  assertCanEditBilling(actor, existing.status);

  return db.$transaction(async (tx) => {
    const items = await tx.ticketItem.findMany({ where: { ticketId, shopId } });
    const subtotal = round2(
      items.reduce((sum, row) => add(sum, row.lineTotal), round2(0)),
    );
    const amount = round2(input.amount);
    if (amount.gt(subtotal)) {
      fail("VALIDATION", "Discount cannot exceed subtotal", 400);
    }

    const before = {
      discountAmount: moneyString(existing.discountAmount),
      discountReason: existing.discountReason,
    };

    const { count } = await tx.ticket.updateMany({
      where: { id: ticketId, shopId, version: input.version, deletedAt: null },
      data: {
        discountAmount: amount,
        discountReason: input.reason,
        version: { increment: 1 },
      },
    });
    if (count !== 1) {
      fail("CONFLICT", "Ticket was modified by someone else", 409);
    }

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "TICKET_DISCOUNT_CHANGED",
      entityType: "ticket",
      entityId: ticketId,
      ticketId,
      before,
      after: {
        discountAmount: moneyString(amount),
        discountReason: input.reason,
      },
    });

    const saved = await recalculateAndSave(tx, ticketId);
    const list = await tx.ticketItem.findMany({
      where: { ticketId, shopId },
      orderBy: { createdAt: "asc" },
    });
    return toBillingSnapshot(saved, list, actor);
  });
}