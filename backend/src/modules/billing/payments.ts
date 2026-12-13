import type {
  Payment,
  PaymentMethod,
  Prisma,
  Ticket,
  TicketStatus,
  TicketType,
} from "@prisma/client";
import { Prisma as PrismaNS } from "@prisma/client";
import { z } from "zod";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, dec, round2, sub } from "../../lib/money.js";
import type { Role } from "../../lib/rbac.js";
import { getPolicies } from "../settings/service.js";
import { recalculateAndSave } from "./service.js";

const paymentMethodSchema = z.enum([
  "CASH",
  "BKASH",
  "NAGAD",
  "ROCKET",
  "BANK",
  "ADJUSTMENT",
]);

function isDecimalString(value: string): boolean {
  try {
    const amount = new PrismaNS.Decimal(value);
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

const positiveMoney = decimalString.refine(
  (value) => new PrismaNS.Decimal(value).gt(0),
  { message: "Amount must be greater than zero" },
);

export const collectPaymentBodySchema = z.object({
  method: paymentMethodSchema,
  amount: positiveMoney,
  txid: z.string().trim().optional(),
  senderPhone: z.string().trim().optional(),
  note: z.string().trim().optional(),
});

export const voidPaymentBodySchema = z.object({
  reason: z.string().trim().min(1),
});

export const refundPaymentBodySchema = z.object({
  amount: positiveMoney,
});

export const deliverTicketBodySchema = z.object({
  version: z.number().int().positive(),
});

export type CollectPaymentBody = z.infer<typeof collectPaymentBodySchema>;
export type VoidPaymentBody = z.infer<typeof voidPaymentBodySchema>;
export type RefundPaymentBody = z.infer<typeof refundPaymentBodySchema>;
export type DeliverTicketBody = z.infer<typeof deliverTicketBodySchema>;

export type PaymentJson = {
  id: string;
  entryType: string;
  method: string;
  amount: string;
  txid: string | null;
  voidedAt: string | null;
};

export type PaymentTotalsJson = {
  dueTotal: string;
  paidTotal: string;
  paymentStatus: string;
  version: number;
};

export type PaymentMutationResult = PaymentTotalsJson & {
  payment: PaymentJson;
};

export type PaymentListResult = PaymentTotalsJson & {
  payments: PaymentJson[];
};

export type DeliverTicketResult = {
  status: string;
  deliveredAt: string;
  dueTotal: string;
  version: number;
};

const TXID_METHODS: PaymentMethod[] = ["BKASH", "NAGAD", "ROCKET", "BANK"];

function paymentToJson(row: Payment): PaymentJson {
  return {
    id: row.id,
    entryType: row.entryType,
    method: row.method,
    amount: round2(row.amount).toFixed(2),
    txid: row.txid,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
  };
}

function totalsFromTicket(ticket: Ticket): PaymentTotalsJson {
  return {
    dueTotal: round2(ticket.dueTotal).toFixed(2),
    paidTotal: round2(ticket.paidTotal).toFixed(2),
    paymentStatus: ticket.paymentStatus,
    version: ticket.version,
  };
}

function mutationResult(payment: Payment, ticket: Ticket): PaymentMutationResult {
  return {
    payment: paymentToJson(payment),
    ...totalsFromTicket(ticket),
  };
}

async function loadTicketInShop(shopId: string, ticketId: string): Promise<Ticket> {
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, shopId, deletedAt: null },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
  return ticket;
}

async function loadTicketInShopTx(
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

function assertCanCollectOnTicket(actor: SessionPayload, ticket: Ticket): void {
  const role = actor.user.role as Role;
  if (
    (role === "FRONT_DESK" || role === "TECHNICIAN") &&
    (ticket.status === "DELIVERED" || ticket.status === "CANCELLED")
  ) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }
}

function assertAdjustmentAllowed(role: Role, method: PaymentMethod): void {
  if (method === "ADJUSTMENT" && role !== "OWNER" && role !== "MANAGER") {
    fail("FORBIDDEN", "You do not have permission", 403);
  }
}

function assertTxidForMethod(method: PaymentMethod, txid: string | undefined): void {
  if (!TXID_METHODS.includes(method)) return;
  if (!txid || txid === "") {
    fail("VALIDATION", "Transaction ID is required for this payment method", 400);
  }
}

function deliverAllowed(status: TicketStatus, ticketType: TicketType): boolean {
  if (status === "READY" || status === "UNCLAIMED") return true;
  if (
    status === "RECEIVED" &&
    (ticketType === "SALE_PRODUCT" || ticketType === "SALE_SOFTWARE")
  ) {
    return true;
  }
  return false;
}

async function commitTicketVersion(
  tx: Prisma.TransactionClient,
  shopId: string,
  id: string,
  version: number,
  data: Prisma.TicketUncheckedUpdateManyInput,
): Promise<void> {
  const { count } = await tx.ticket.updateMany({
    where: { id, shopId, version, deletedAt: null },
    data: { ...data, version: { increment: 1 } },
  });
  if (count !== 1) {
    fail("CONFLICT", "Ticket was modified by someone else", 409);
  }
}

function netCollectedOnTicket(rows: Payment[]): PrismaNS.Decimal {
  let paid = dec(0);
  let refunded = dec(0);
  for (const row of rows) {
    if (row.voidedAt) continue;
    if (row.entryType === "REFUND") refunded = add(refunded, row.amount);
    else paid = add(paid, row.amount);
  }
  return round2(sub(paid, refunded));
}

export async function listTicketPayments(
  actor: SessionPayload,
  ticketId: string,
): Promise<PaymentListResult> {
  const shopId = actor.shop.id;
  const ticket = await loadTicketInShop(shopId, ticketId);
  const payments = await db.payment.findMany({
    where: { ticketId, shopId },
    orderBy: { receivedAt: "asc" },
  });
  return {
    payments: payments.map(paymentToJson),
    ...totalsFromTicket(ticket),
  };
}

export async function collectPayment(
  actor: SessionPayload,
  ticketId: string,
  input: CollectPaymentBody,
): Promise<PaymentMutationResult> {
  const shopId = actor.shop.id;
  const role = actor.user.role as Role;
  const policies = await getPolicies(shopId);

  if (role === "TECHNICIAN" && !policies.technicianCanCollectPay) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }

  assertAdjustmentAllowed(role, input.method);
  assertTxidForMethod(input.method, input.txid);

  return db.$transaction(async (tx) => {
    const ticket = await loadTicketInShopTx(tx, shopId, ticketId);
    assertCanCollectOnTicket(actor, ticket);

    const created = await tx.payment.create({
      data: {
        shopId,
        ticketId,
        customerId: ticket.customerId,
        entryType: "PAYMENT",
        method: input.method,
        amount: round2(input.amount),
        txid: input.txid?.trim() || null,
        senderPhone: input.senderPhone?.trim() || null,
        note: input.note?.trim() || null,
        receivedById: actor.user.id,
      },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "PAYMENT_COLLECTED",
      entityType: "payment",
      entityId: created.id,
      ticketId,
      customerId: ticket.customerId,
      after: paymentToJson(created),
    });

    const updated = await recalculateAndSave(tx, ticketId);
    return mutationResult(created, updated);
  });
}

export async function voidPayment(
  actor: SessionPayload,
  paymentId: string,
  input: VoidPaymentBody,
): Promise<PaymentMutationResult> {
  const shopId = actor.shop.id;

  return db.$transaction(async (tx) => {
    const existing = await tx.payment.findFirst({
      where: { id: paymentId, shopId },
    });
    if (!existing) {
      fail("NOT_FOUND", "Payment not found", 404);
    }
    if (existing.voidedAt) {
      fail("BAD_STATE", "Payment is already voided", 409);
    }

    const now = new Date();
    const voided = await tx.payment.update({
      where: { id: paymentId },
      data: {
        voidedAt: now,
        voidedById: actor.user.id,
        voidReason: input.reason.trim(),
      },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "PAYMENT_VOIDED",
      entityType: "payment",
      entityId: voided.id,
      ticketId: existing.ticketId,
      customerId: existing.customerId,
      before: paymentToJson(existing),
      after: paymentToJson(voided),
      summary: input.reason.trim(),
    });

    const updated = await recalculateAndSave(tx, existing.ticketId);
    return mutationResult(voided, updated);
  });
}

export async function refundPayment(
  actor: SessionPayload,
  paymentId: string,
  input: RefundPaymentBody,
): Promise<PaymentMutationResult> {
  const shopId = actor.shop.id;
  const refundAmount = round2(input.amount);

  return db.$transaction(async (tx) => {
    const source = await tx.payment.findFirst({
      where: { id: paymentId, shopId },
    });
    if (!source) {
      fail("NOT_FOUND", "Payment not found", 404);
    }
    if (source.voidedAt || source.entryType !== "PAYMENT") {
      fail("BAD_STATE", "Payment cannot be refunded", 409);
    }

    const ticketRows = await tx.payment.findMany({
      where: { ticketId: source.ticketId, shopId },
    });
    const netCollected = netCollectedOnTicket(ticketRows);
    if (refundAmount.gt(netCollected)) {
      fail("VALIDATION", "Refund amount exceeds net collected", 400);
    }

    const created = await tx.payment.create({
      data: {
        shopId,
        ticketId: source.ticketId,
        customerId: source.customerId,
        entryType: "REFUND",
        method: source.method,
        amount: refundAmount,
        receivedById: actor.user.id,
      },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "PAYMENT_REFUNDED",
      entityType: "payment",
      entityId: created.id,
      ticketId: source.ticketId,
      customerId: source.customerId,
      after: paymentToJson(created),
    });

    const updated = await recalculateAndSave(tx, source.ticketId);
    return mutationResult(created, updated);
  });
}

export async function deliverTicket(
  actor: SessionPayload,
  ticketId: string,
  input: DeliverTicketBody,
): Promise<DeliverTicketResult> {
  const shopId = actor.shop.id;
  const policies = await getPolicies(shopId);

  return db.$transaction(async (tx) => {
    const existing = await loadTicketInShopTx(tx, shopId, ticketId);

    if (!deliverAllowed(existing.status, existing.ticketType)) {
      fail("BAD_STATE", "Ticket cannot be delivered from this status", 409);
    }
    if (existing.deliveryFrozen) {
      fail("BAD_STATE", "Delivery is frozen on this ticket", 409);
    }

    const due = round2(existing.dueTotal);
    if (due.gt(0) && !policies.allowCreditDelivery) {
      fail("BAD_STATE", "Outstanding balance must be paid before delivery", 409);
    }

    if (due.gt(0) && policies.allowCreditDelivery) {
      await tx.customer.update({
        where: { id: existing.customerId },
        data: { dueBalance: { increment: due } },
      });
    }

    const now = new Date();
    await commitTicketVersion(tx, shopId, ticketId, input.version, {
      status: "DELIVERED",
      deliveredAt: now,
    });

    const ticket = await loadTicketInShopTx(tx, shopId, ticketId);

    await tx.ticketStatusHistory.create({
      data: {
        ticketId,
        fromStatus: existing.status,
        toStatus: "DELIVERED",
        changedById: actor.user.id,
      },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "TICKET_DELIVERED",
      entityType: "ticket",
      entityId: ticketId,
      ticketId,
      customerId: existing.customerId,
      before: { status: existing.status },
      after: { status: "DELIVERED" },
    });

    return {
      status: ticket.status,
      deliveredAt: (ticket.deliveredAt ?? now).toISOString(),
      dueTotal: round2(ticket.dueTotal).toFixed(2),
      version: ticket.version,
    };
  });
}