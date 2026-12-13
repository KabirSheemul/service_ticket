import type { CashbookDay, Payment, PaymentMethod, Prisma } from "@prisma/client";
import { z } from "zod";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, dec, round2, sub } from "../../lib/money.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const MFS_METHODS = new Set<PaymentMethod>(["BKASH", "NAGAD", "ROCKET"]);

const ALL_METHODS: PaymentMethod[] = [
  "CASH",
  "BKASH",
  "NAGAD",
  "ROCKET",
  "BANK",
  "ADJUSTMENT",
];

export const dateQuerySchema = z
  .string()
  .regex(DATE_RE)
  .optional();

export const closeDayBodySchema = z.object({
  date: z.string().regex(DATE_RE),
  closingCash: z.string().trim().optional(),
  varianceNote: z.string().trim().optional(),
});

export type CloseDayBody = z.infer<typeof closeDayBodySchema>;

export type MethodTotal = {
  method: string;
  payments: string;
  refunds: string;
  expenses: string;
  net: string;
};

export type CashbookResult = {
  date: string;
  expectedCash: string;
  mfsIn: string;
  methods: MethodTotal[];
};

export type DayCloseResult = {
  date: string;
  expectedCash: string;
  closingCash: string | null;
  varianceNote: string | null;
  closedAt: string | null;
};

function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function resolveCashbookDate(date: string | undefined): string {
  if (date === undefined) return dhakaToday();
  if (!DATE_RE.test(date)) {
    fail("VALIDATION", "Invalid date", 400);
  }
  return date;
}

export function dhakaDayBounds(date: string): { start: Date; end: Date } {
  if (!DATE_RE.test(date)) {
    fail("VALIDATION", "Invalid date", 400);
  }
  const start = new Date(`${date}T00:00:00.000+06:00`);
  const end = new Date(`${date}T23:59:59.999+06:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    fail("VALIDATION", "Invalid date", 400);
  }
  return { start, end };
}

function dayStorageDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function emptyMethodMap(): Record<PaymentMethod, Prisma.Decimal> {
  return {
    CASH: dec(0),
    BKASH: dec(0),
    NAGAD: dec(0),
    ROCKET: dec(0),
    BANK: dec(0),
    ADJUSTMENT: dec(0),
  };
}

function accumulatePayments(
  payments: Payment[],
): {
  paymentTotals: Record<PaymentMethod, Prisma.Decimal>;
  refundTotals: Record<PaymentMethod, Prisma.Decimal>;
} {
  const paymentTotals = emptyMethodMap();
  const refundTotals = emptyMethodMap();
  for (const row of payments) {
    if (row.voidedAt) continue;
    if (row.entryType === "REFUND") {
      refundTotals[row.method] = add(refundTotals[row.method], row.amount);
    } else {
      paymentTotals[row.method] = add(paymentTotals[row.method], row.amount);
    }
  }
  return { paymentTotals, refundTotals };
}

function accumulateExpenses(
  rows: { method: PaymentMethod; amount: Prisma.Decimal }[],
): Record<PaymentMethod, Prisma.Decimal> {
  const expenseTotals = emptyMethodMap();
  for (const row of rows) {
    expenseTotals[row.method] = add(expenseTotals[row.method], row.amount);
  }
  return expenseTotals;
}

function buildMethodTotals(input: {
  paymentTotals: Record<PaymentMethod, Prisma.Decimal>;
  refundTotals: Record<PaymentMethod, Prisma.Decimal>;
  expenseTotals: Record<PaymentMethod, Prisma.Decimal>;
}): { methods: MethodTotal[]; expectedCash: Prisma.Decimal; mfsIn: Prisma.Decimal } {
  const methods: MethodTotal[] = [];
  let expectedCash = dec(0);
  let mfsIn = dec(0);

  for (const method of ALL_METHODS) {
    const payments = round2(input.paymentTotals[method]);
    const refunds = round2(input.refundTotals[method]);
    const expenses = round2(input.expenseTotals[method]);
    const net = round2(sub(sub(payments, refunds), expenses));
    methods.push({
      method,
      payments: payments.toFixed(2),
      refunds: refunds.toFixed(2),
      expenses: expenses.toFixed(2),
      net: net.toFixed(2),
    });
    if (method === "CASH") expectedCash = net;
    if (MFS_METHODS.has(method)) {
      mfsIn = add(mfsIn, sub(payments, refunds));
    }
  }

  return { methods, expectedCash: round2(expectedCash), mfsIn: round2(mfsIn) };
}

async function loadDayMoney(shopId: string, date: string) {
  const { start, end } = dhakaDayBounds(date);
  const [payments, expenses] = await Promise.all([
    db.payment.findMany({
      where: {
        shopId,
        receivedAt: { gte: start, lte: end },
      },
    }),
    db.expense.findMany({
      where: {
        shopId,
        spentAt: { gte: start, lte: end },
      },
      select: { method: true, amount: true },
    }),
  ]);
  const { paymentTotals, refundTotals } = accumulatePayments(payments);
  const expenseTotals = accumulateExpenses(expenses);
  return buildMethodTotals({ paymentTotals, refundTotals, expenseTotals });
}

function mapDayClose(row: CashbookDay | null, date: string, liveExpected: string): DayCloseResult {
  if (!row?.closedAt) {
    return {
      date,
      expectedCash: liveExpected,
      closingCash: null,
      varianceNote: null,
      closedAt: null,
    };
  }
  return {
    date,
    expectedCash: row.expectedCash?.toFixed(2) ?? liveExpected,
    closingCash: row.closingCash?.toFixed(2) ?? null,
    varianceNote: row.varianceNote,
    closedAt: row.closedAt.toISOString(),
  };
}

export async function getCashbook(
  actor: SessionPayload,
  dateInput?: string,
): Promise<CashbookResult> {
  const date = resolveCashbookDate(dateInput);
  const { methods, expectedCash, mfsIn } = await loadDayMoney(actor.shop.id, date);
  return {
    date,
    expectedCash: expectedCash.toFixed(2),
    mfsIn: mfsIn.toFixed(2),
    methods,
  };
}

export async function getDayClose(
  actor: SessionPayload,
  dateInput?: string,
): Promise<DayCloseResult> {
  const date = resolveCashbookDate(dateInput);
  const { expectedCash } = await loadDayMoney(actor.shop.id, date);
  const liveExpected = expectedCash.toFixed(2);
  const row = await db.cashbookDay.findUnique({
    where: {
      shopId_day: {
        shopId: actor.shop.id,
        day: dayStorageDate(date),
      },
    },
  });
  return mapDayClose(row, date, liveExpected);
}

function parseOptionalMoney(value: string | undefined): Prisma.Decimal | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  let amount: Prisma.Decimal;
  try {
    amount = dec(value);
  } catch {
    fail("VALIDATION", "Invalid closing cash", 400);
  }
  if (!amount.isFinite()) {
    fail("VALIDATION", "Invalid closing cash", 400);
  }
  return round2(amount);
}

export async function closeDay(
  actor: SessionPayload,
  body: CloseDayBody,
): Promise<DayCloseResult> {
  const date = resolveCashbookDate(body.date);
  const day = dayStorageDate(date);
  const { expectedCash } = await loadDayMoney(actor.shop.id, date);
  const expectedCashFixed = expectedCash.toFixed(2);
  const closingCashInput = parseOptionalMoney(body.closingCash);

  const existing = await db.cashbookDay.findUnique({
    where: { shopId_day: { shopId: actor.shop.id, day } },
  });

  if (existing?.closedAt) {
    if (actor.user.role !== "OWNER") {
      fail("FORBIDDEN", "You do not have permission", 403);
    }
    const note = body.varianceNote?.trim() || existing.varianceNote;
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.cashbookDay.update({
        where: { id: existing.id },
        data: { varianceNote: note },
      });
      await writeAudit(tx, {
        shopId: actor.shop.id,
        actorUserId: actor.user.id,
        action: "CASHBOOK_NOTE_UPDATED",
        entityType: "cashbook_day",
        entityId: row.id,
        before: { varianceNote: existing.varianceNote },
        after: { varianceNote: row.varianceNote },
      });
      return row;
    });
    return mapDayClose(updated, date, expectedCashFixed);
  }

  const created = await db.$transaction(async (tx) => {
    const row = await tx.cashbookDay.upsert({
      where: { shopId_day: { shopId: actor.shop.id, day } },
      create: {
        shopId: actor.shop.id,
        day,
        expectedCash,
        closingCash: closingCashInput,
        varianceNote: body.varianceNote?.trim() || null,
        closedAt: new Date(),
        closedById: actor.user.id,
      },
      update: {
        expectedCash,
        closingCash: closingCashInput,
        varianceNote: body.varianceNote?.trim() || null,
        closedAt: new Date(),
        closedById: actor.user.id,
      },
    });
    await writeAudit(tx, {
      shopId: actor.shop.id,
      actorUserId: actor.user.id,
      action: "DAY_CLOSED",
      entityType: "cashbook_day",
      entityId: row.id,
      after: {
        date,
        expectedCash: expectedCashFixed,
        closingCash: row.closingCash?.toFixed(2) ?? null,
        varianceNote: row.varianceNote,
      },
    });
    return row;
  });

  return mapDayClose(created, date, expectedCashFixed);
}