import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import cashbookRoutes from "../../src/routes/accounts/cashbook/route";
import dayCloseRoutes from "../../src/routes/accounts/day-close/route";
import expenseRoutes from "../../src/routes/accounts/expenses/route";

type RoleKey = "own" | "mgr" | "desk";

type MethodTotal = {
  method: string;
  payments: string;
  refunds: string;
  expenses: string;
  net: string;
};

type CashbookBody = {
  date: string;
  expectedCash: string;
  mfsIn: string;
  methods: MethodTotal[];
};

type ExpenseBody = {
  expense: {
    id: string;
    category: string;
    amount: string;
    method: string;
    note: string | null;
  };
};

type ExpenseList = {
  expenses: { id: string; amount: string; method: string }[];
};

type DayCloseBody = {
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

function cookieHeader(headers: Record<string, unknown>): string {
  const raw = headers["set-cookie"];
  if (Array.isArray(raw)) return raw.join("\n");
  return typeof raw === "string" ? raw : "";
}

function sessionToken(header: string): string | undefined {
  const match = /(?:^|\n)st_session=([^;\n]*)/.exec(header);
  if (!match || match[1] === "") return undefined;
  return decodeURIComponent(match[1]);
}

describe("accounts cashbook", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "cashbook-secret-1";
  const today = dhakaToday();
  let shopId = "";
  let ownerId = "";
  let customerId = "";
  let ticketId = "";
  let app: FastifyInstance;
  const cookies: Record<RoleKey, string> = { own: "", mgr: "", desk: "" };

  beforeAll(async () => {
    app = Fastify();
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof AppError) {
        return reply.status(error.status).send({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
          },
        });
      }
      return reply.status(500).send({
        error: { code: "BAD_STATE", message: "Internal server error" },
      });
    });
    await app.register(authRoutes);
    await app.register(cashbookRoutes);
    await app.register(expenseRoutes);
    await app.register(dayCloseRoutes);

    const shop = await db.shop.create({ data: { name: `ST-026 ${suffix}` } });
    shopId = shop.id;
    const owner = await db.user.create({
      data: {
        shopId,
        username: `own-${suffix}`,
        fullName: "Owner",
        role: "OWNER",
        passwordHash: await hashPassword(password),
      },
    });
    ownerId = owner.id;
    await db.user.create({
      data: {
        shopId,
        username: `mgr-${suffix}`,
        fullName: "Manager",
        role: "MANAGER",
        passwordHash: await hashPassword(password),
      },
    });
    await db.user.create({
      data: {
        shopId,
        username: `desk-${suffix}`,
        fullName: "Front Desk",
        role: "FRONT_DESK",
        passwordHash: await hashPassword(password),
      },
    });
    const customer = await db.customer.create({
      data: { shopId, name: `Customer ${suffix}`, createdById: ownerId },
    });
    customerId = customer.id;
    const ticket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `CB-${suffix}`,
        claimCode: `CBC-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        title: "Cashbook",
        customerId,
        createdById: ownerId,
      },
    });
    ticketId = ticket.id;

    for (const name of ["own", "mgr", "desk"] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: `${name}-${suffix}`, password },
      });
      expect(response.statusCode).toBe(200);
      const token = sessionToken(cookieHeader(response.headers));
      expect(token).toBeTruthy();
      cookies[name] = `st_session=${token}`;
    }
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.cashbookDay.deleteMany({ where: { shopId } });
      await db.expense.deleteMany({ where: { shopId } });
      await db.payment.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  }, 60_000);

  function cashbook(role: RoleKey) {
    return app.inject({
      method: "GET",
      url: `/api/accounts/cashbook?date=${today}`,
      headers: { cookie: cookies[role] },
    });
  }

  function postExpense(role: RoleKey, payload: Record<string, unknown>) {
    return app.inject({
      method: "POST",
      url: "/api/accounts/expenses",
      headers: { cookie: cookies[role] },
      payload,
    });
  }

  function listExpenses(role: RoleKey) {
    return app.inject({
      method: "GET",
      url: `/api/accounts/expenses?date=${today}`,
      headers: { cookie: cookies[role] },
    });
  }

  function dayClose(role: RoleKey, method: "GET" | "POST", payload?: Record<string, unknown>) {
    return app.inject({
      method,
      url: method === "GET" ? `/api/accounts/day-close?date=${today}` : "/api/accounts/day-close",
      headers: { cookie: cookies[role] },
      payload,
    });
  }

  async function insertPayment(input: {
    method: "CASH" | "BKASH";
    amount: string;
    entryType?: "PAYMENT" | "REFUND";
    voided?: boolean;
  }) {
    await db.payment.create({
      data: {
        shopId,
        ticketId,
        customerId,
        entryType: input.entryType ?? "PAYMENT",
        method: input.method,
        amount: input.amount,
        receivedById: ownerId,
        receivedAt: new Date(),
        voidedAt: input.voided ? new Date() : null,
      },
    });
  }

  it("nets a cash expense, keeps bKash in MFS, and ignores voids and applies cash refunds", async () => {
    await insertPayment({ method: "CASH", amount: "1000.00" });
    const expense = await postExpense("own", {
      category: "RENT",
      amount: "200.00",
      method: "CASH",
      note: "shop rent",
    });
    expect(expense.statusCode).toBe(200);
    const expenseBody = expense.json() as ExpenseBody;
    expect(expenseBody.expense.amount).toBe("200.00");
    expect(expenseBody.expense.method).toBe("CASH");

    const audited = await db.auditEvent.findMany({
      where: { shopId, action: "EXPENSE_RECORDED" },
    });
    expect(audited).toHaveLength(1);

    const listed = await listExpenses("own");
    expect(listed.statusCode).toBe(200);
    const listedBody = listed.json() as ExpenseList;
    expect(listedBody.expenses.some((row) => row.amount === "200.00" && row.method === "CASH")).toBe(
      true,
    );

    const drawer = await cashbook("own");
    expect(drawer.statusCode).toBe(200);
    const drawerBody = drawer.json() as CashbookBody;
    expect(drawerBody.date).toBe(today);
    expect(drawerBody.expectedCash).toBe("800.00");
    expect(drawerBody.mfsIn).toBe("0.00");
    const cash = drawerBody.methods.find((row) => row.method === "CASH");
    expect(cash?.net).toBe("800.00");
    expect(cash?.payments).toBe("1000.00");
    expect(cash?.expenses).toBe("200.00");

    await insertPayment({ method: "CASH", amount: "100.00", entryType: "REFUND" });
    const afterRefund = await cashbook("own");
    expect((afterRefund.json() as CashbookBody).expectedCash).toBe("700.00");

    await insertPayment({ method: "BKASH", amount: "250.00" });
    const withMfs = (await cashbook("own")).json() as CashbookBody;
    expect(withMfs.expectedCash).toBe("700.00");
    expect(withMfs.mfsIn).toBe("250.00");

    await insertPayment({ method: "CASH", amount: "400.00", voided: true });
    const afterVoid = (await cashbook("own")).json() as CashbookBody;
    expect(afterVoid.expectedCash).toBe("700.00");
    expect(afterVoid.mfsIn).toBe("250.00");
  });

  it("returns 403 for Front Desk on cashbook, expenses, and day close", async () => {
    const reads = await Promise.all([
      cashbook("desk"),
      listExpenses("desk"),
      dayClose("desk", "GET"),
    ]);
    const writes = await Promise.all([
      postExpense("desk", {
        category: "MISC",
        amount: "10.00",
        method: "CASH",
        note: "denied",
      }),
      dayClose("desk", "POST", { date: today, varianceNote: "denied" }),
    ]);
    for (const response of [...reads, ...writes]) {
      expect(response.statusCode).toBe(403);
      expect((response.json() as { error: { code: string } }).error.code).toBe("FORBIDDEN");
    }
  });

  it("rejects non-decimal closing cash on day close", async () => {
    const invalid = await dayClose("own", "POST", {
      date: today,
      closingCash: "not-a-decimal",
      varianceNote: "bad input",
    });
    expect(invalid.statusCode).toBe(400);
    expect((invalid.json() as { error: { code: string } }).error.code).toBe("VALIDATION");
  });

  it("persists a day-close variance note and lets only the owner edit it", async () => {
    const closed = await dayClose("own", "POST", {
      date: today,
      closingCash: "790.00",
      varianceNote: "drawer short 20",
    });
    expect(closed.statusCode).toBe(200);
    const closedBody = closed.json() as DayCloseBody;
    expect(closedBody.date).toBe(today);
    expect(closedBody.varianceNote).toBe("drawer short 20");
    expect(closedBody.closingCash).toBe("790.00");
    expect(closedBody.closedAt).toBeTruthy();

    const stored = await db.cashbookDay.findFirst({ where: { shopId } });
    expect(stored?.varianceNote).toBe("drawer short 20");
    expect(stored?.expectedCash?.toFixed(2)).toBe(closedBody.expectedCash);
    const dayAudit = await db.auditEvent.findFirst({
      where: { shopId, action: "DAY_CLOSED" },
    });
    expect(dayAudit).toBeTruthy();

    const edited = await dayClose("own", "POST", {
      date: today,
      varianceNote: "recounted",
      closingCash: "1.00",
    });
    expect(edited.statusCode).toBe(200);
    const editedBody = edited.json() as DayCloseBody;
    expect(editedBody.varianceNote).toBe("recounted");
    expect(editedBody.closingCash).toBe("790.00");
    expect(editedBody.expectedCash).toBe(closedBody.expectedCash);

    const manager = await dayClose("mgr", "POST", {
      date: today,
      varianceNote: "manager edit",
    });
    expect(manager.statusCode).toBe(403);
    expect((manager.json() as { error: { code: string } }).error.code).toBe("FORBIDDEN");

    const after = await db.cashbookDay.findFirst({ where: { shopId } });
    expect(after?.varianceNote).toBe("recounted");
    expect(after?.closingCash?.toFixed(2)).toBe("790.00");
    const noteAudit = await db.auditEvent.findFirst({
      where: { shopId, action: "CASHBOOK_NOTE_UPDATED" },
    });
    expect(noteAudit).toBeTruthy();
  });
});
