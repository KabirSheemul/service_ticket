import type { Expense, ExpenseCategory, PaymentMethod } from "@prisma/client";
import { Prisma as PrismaNS } from "@prisma/client";
import { z } from "zod";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { dec, round2 } from "../../lib/money.js";

import { dhakaDayBounds, resolveCashbookDate } from "./cashbook.js";

const expenseCategorySchema = z.enum([
  "PARTS_PURCHASE",
  "RENT",
  "UTILITIES",
  "SALARY",
  "TRANSPORT",
  "MISC",
]);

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

const positiveMoney = z
  .string()
  .trim()
  .min(1)
  .refine(isDecimalString, "Invalid decimal amount")
  .refine((value) => new PrismaNS.Decimal(value).gt(0), {
    message: "Amount must be greater than zero",
  });

export const createExpenseBodySchema = z.object({
  category: expenseCategorySchema,
  amount: positiveMoney,
  method: paymentMethodSchema,
  note: z.string().trim().optional(),
});

export type CreateExpenseBody = z.infer<typeof createExpenseBodySchema>;

export type ExpenseJson = {
  id: string;
  category: string;
  amount: string;
  method: string;
  note: string | null;
  spentAt: string;
};

function mapExpense(row: Expense): ExpenseJson {
  return {
    id: row.id,
    category: row.category,
    amount: row.amount.toFixed(2),
    method: row.method,
    note: row.note,
    spentAt: row.spentAt.toISOString(),
  };
}

export async function createExpense(
  actor: SessionPayload,
  body: CreateExpenseBody,
): Promise<{ expense: ExpenseJson }> {
  const amount = round2(dec(body.amount));
  const expense = await db.$transaction(async (tx) => {
    const row = await tx.expense.create({
      data: {
        shopId: actor.shop.id,
        category: body.category as ExpenseCategory,
        amount,
        method: body.method as PaymentMethod,
        note: body.note?.trim() || null,
        createdById: actor.user.id,
        spentAt: new Date(),
      },
    });
    await writeAudit(tx, {
      shopId: actor.shop.id,
      actorUserId: actor.user.id,
      action: "EXPENSE_RECORDED",
      entityType: "expense",
      entityId: row.id,
      after: {
        category: row.category,
        amount: row.amount.toFixed(2),
        method: row.method,
        note: row.note,
      },
    });
    return row;
  });
  return { expense: mapExpense(expense) };
}

export async function listExpenses(
  actor: SessionPayload,
  dateInput?: string,
): Promise<{ expenses: ExpenseJson[] }> {
  const date = resolveCashbookDate(dateInput);
  const { start, end } = dhakaDayBounds(date);
  const rows = await db.expense.findMany({
    where: {
      shopId: actor.shop.id,
      spentAt: { gte: start, lte: end },
    },
    orderBy: { spentAt: "desc" },
  });
  return { expenses: rows.map(mapExpense) };
}