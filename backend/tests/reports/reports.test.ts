import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import reportRoutes from "../../src/routes/reports/routes";

const day = "2026-06-15";
const emptyDay = "2020-01-02";
const inRange = new Date("2026-06-15T12:00:00.000+06:00");
const outOfRange = new Date("2026-06-01T12:00:00.000+06:00");

type RoleKey = "own" | "mgr" | "desk";

type RevenueReport = {
  from: string;
  to: string;
  rows: { ticketType: string; netPayable: string }[];
  total: string;
};

type WorkloadReport = {
  from: string;
  to: string;
  rows: {
    userId: string;
    fullName: string;
    assignedCount: number;
    deliveredCount: number;
  }[];
  assignedTotal: number;
  deliveredTotal: number;
};

type PaymentsReport = {
  from: string;
  to: string;
  rows: { method: string; amount: string }[];
  total: string;
};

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

function csvLines(body: string): string[] {
  return body
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

describe("reports", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "reports-secret-1";
  let shopId = "";
  let otherShopId = "";
  let ownerId = "";
  let techId = "";
  let customerId = "";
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
    await app.register(reportRoutes);

    const shop = await db.shop.create({ data: { name: `ST-028 ${suffix}` } });
    shopId = shop.id;
    const other = await db.shop.create({ data: { name: `ST-028 other ${suffix}` } });
    otherShopId = other.id;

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
    const tech = await db.user.create({
      data: {
        shopId,
        username: `tech-${suffix}`,
        fullName: "Tech Report",
        role: "TECHNICIAN",
        passwordHash: await hashPassword(password),
      },
    });
    techId = tech.id;

    const customer = await db.customer.create({
      data: { shopId, name: `Customer ${suffix}`, createdById: ownerId },
    });
    customerId = customer.id;

    const hardwareA = await createTicket({
      shop: shopId,
      code: "HW1",
      net: "100.50",
      status: "RECEIVED",
      receivedAt: inRange,
    });
    await createTicket({
      shop: shopId,
      code: "HW2",
      net: "49.50",
      status: "READY",
      receivedAt: inRange,
    });
    await createTicket({
      shop: shopId,
      code: "CAN",
      net: "80.00",
      status: "CANCELLED",
      receivedAt: inRange,
    });
    await createTicket({
      shop: shopId,
      code: "OUT",
      net: "10.00",
      status: "RECEIVED",
      receivedAt: outOfRange,
    });
    await createTicket({
      shop: shopId,
      code: "DLV",
      net: "20.00",
      status: "DELIVERED",
      receivedAt: outOfRange,
      deliveredAt: inRange,
      assignedToId: techId,
    });
    await createTicket({
      shop: shopId,
      code: "ASG",
      net: "0.00",
      status: "RECEIVED",
      receivedAt: inRange,
      assignedToId: techId,
    });
    await createTicket({
      shop: shopId,
      code: "UNA",
      net: "7.00",
      status: "DELIVERED",
      receivedAt: outOfRange,
      deliveredAt: inRange,
    });

    await db.payment.create({
      data: {
        shopId,
        ticketId: hardwareA,
        customerId,
        method: "CASH",
        amount: "10.00",
        receivedById: ownerId,
        receivedAt: inRange,
      },
    });
    await db.payment.create({
      data: {
        shopId,
        ticketId: hardwareA,
        customerId,
        method: "CASH",
        amount: "5.50",
        receivedById: ownerId,
        receivedAt: inRange,
      },
    });
    await db.payment.create({
      data: {
        shopId,
        ticketId: hardwareA,
        customerId,
        method: "CASH",
        amount: "9.00",
        receivedById: ownerId,
        receivedAt: inRange,
        voidedAt: inRange,
        voidedById: ownerId,
      },
    });
    await db.payment.create({
      data: {
        shopId,
        ticketId: hardwareA,
        customerId,
        method: "BKASH",
        amount: "7.00",
        receivedById: ownerId,
        receivedAt: outOfRange,
      },
    });

    const otherOwner = await db.user.create({
      data: {
        shopId: otherShopId,
        username: `own-other-${suffix}`,
        fullName: "Other Owner",
        role: "OWNER",
        passwordHash: await hashPassword(password),
      },
    });
    const otherCustomer = await db.customer.create({
      data: { shopId: otherShopId, name: `Other ${suffix}`, createdById: otherOwner.id },
    });
    const otherTicket = await db.ticket.create({
      data: {
        shopId: otherShopId,
        ticketNo: `OTH-${suffix}`,
        claimCode: `OTHC-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        status: "RECEIVED",
        title: "OTH",
        customerId: otherCustomer.id,
        createdById: otherOwner.id,
        netPayable: "1000.00",
        receivedAt: inRange,
      },
    });
    await db.payment.create({
      data: {
        shopId: otherShopId,
        ticketId: otherTicket.id,
        customerId: otherCustomer.id,
        method: "CASH",
        amount: "500.00",
        receivedById: otherOwner.id,
        receivedAt: inRange,
      },
    });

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
    await destroyShop(shopId);
    await destroyShop(otherShopId);
    if (app) await app.close();
    await db.$disconnect();
  });

  async function createTicket(input: {
    shop: string;
    code: string;
    net: string;
    status: "RECEIVED" | "READY" | "DELIVERED" | "CANCELLED";
    receivedAt: Date;
    deliveredAt?: Date;
    assignedToId?: string;
  }): Promise<string> {
    const ticket = await db.ticket.create({
      data: {
        shopId: input.shop,
        ticketNo: `${input.code}-${suffix}`,
        claimCode: `${input.code}C-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        status: input.status,
        title: input.code,
        customerId,
        createdById: ownerId,
        netPayable: input.net,
        receivedAt: input.receivedAt,
        deliveredAt: input.deliveredAt,
        assignedToId: input.assignedToId,
      },
    });
    return ticket.id;
  }

  async function destroyShop(id: string): Promise<void> {
    if (!id) return;
    await db.auditEvent.deleteMany({ where: { shopId: id } });
    await db.payment.deleteMany({ where: { shopId: id } });
    await db.ticket.deleteMany({ where: { shopId: id } });
    await db.session.deleteMany({ where: { user: { shopId: id } } });
    await db.customer.deleteMany({ where: { shopId: id } });
    await db.user.deleteMany({ where: { shopId: id } });
    await db.shop.deleteMany({ where: { id } });
  }

  function get(role: RoleKey, url: string) {
    return app.inject({
      method: "GET",
      url,
      headers: { cookie: cookies[role] },
    });
  }

  it("sums two hardware tickets and excludes a cancelled ticket", async () => {
    const response = await get("own", `/api/reports/revenue?from=${day}&to=${day}`);
    expect(response.statusCode).toBe(200);
    const body = response.json<RevenueReport>();
    expect(body.rows).toEqual([
      { ticketType: "SERVICE_HARDWARE", netPayable: "150.00" },
    ]);
    expect(body.total).toBe("150.00");
    expect(JSON.stringify(body)).not.toContain("80.00");
    expect(JSON.stringify(body)).not.toContain("1000.00");

    const manager = await get("mgr", `/api/reports/revenue?from=${day}&to=${day}`);
    expect(manager.statusCode).toBe(200);
    expect(manager.json<RevenueReport>().total).toBe("150.00");
  });

  it("counts a delivered ticket for the assignee", async () => {
    const response = await get("own", `/api/reports/workload?from=${day}&to=${day}`);
    expect(response.statusCode).toBe(200);
    const body = response.json<WorkloadReport>();
    expect(body.rows).toEqual([
      {
        userId: techId,
        fullName: "Tech Report",
        assignedCount: 1,
        deliveredCount: 1,
      },
    ]);
    expect(body.assignedTotal).toBe(1);
    expect(body.deliveredTotal).toBe(1);
  });

  it("sums non-void payments by method", async () => {
    const response = await get("own", `/api/reports/payments?from=${day}&to=${day}`);
    expect(response.statusCode).toBe(200);
    const body = response.json<PaymentsReport>();
    expect(body.rows).toEqual([{ method: "CASH", amount: "15.50" }]);
    expect(body.total).toBe("15.50");
    expect(JSON.stringify(body)).not.toContain("9.00");
    expect(JSON.stringify(body)).not.toContain("500.00");
  });

  it("returns CSV column names and zeroes for an empty range", async () => {
    const revenueCsv = await get(
      "own",
      `/api/reports/revenue?from=${day}&to=${day}&format=csv`,
    );
    expect(revenueCsv.statusCode).toBe(200);
    expect(revenueCsv.headers["content-type"]).toMatch(/text\/csv/);
    const revenueLines = csvLines(revenueCsv.body);
    expect(revenueLines[0]).toBe("ticket_type,net_payable");
    expect(revenueLines).toContain("SERVICE_HARDWARE,150.00");

    const workloadCsv = await get(
      "own",
      `/api/reports/workload?from=${day}&to=${day}&format=csv`,
    );
    expect(csvLines(workloadCsv.body)[0]).toBe(
      "user_id,full_name,assigned_count,delivered_count",
    );
    expect(workloadCsv.body).toContain(`Tech Report,1,1`);

    const paymentsCsv = await get(
      "own",
      `/api/reports/payments?from=${day}&to=${day}&format=csv`,
    );
    expect(csvLines(paymentsCsv.body)[0]).toBe("method,amount");
    expect(paymentsCsv.body).toContain("CASH,15.50");

    const emptyRevenue = await get(
      "own",
      `/api/reports/revenue?from=${emptyDay}&to=${emptyDay}`,
    );
    expect(emptyRevenue.json<RevenueReport>()).toMatchObject({
      rows: [],
      total: "0.00",
    });
    const emptyWorkload = await get(
      "own",
      `/api/reports/workload?from=${emptyDay}&to=${emptyDay}`,
    );
    expect(emptyWorkload.json<WorkloadReport>()).toMatchObject({
      rows: [],
      assignedTotal: 0,
      deliveredTotal: 0,
    });
    const emptyPayments = await get(
      "own",
      `/api/reports/payments?from=${emptyDay}&to=${emptyDay}`,
    );
    expect(emptyPayments.json<PaymentsReport>()).toMatchObject({
      rows: [],
      total: "0.00",
    });

    const emptyCsv = await get(
      "own",
      `/api/reports/revenue?from=${emptyDay}&to=${emptyDay}&format=csv`,
    );
    expect(emptyCsv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csvLines(emptyCsv.body)).toEqual(["ticket_type,net_payable"]);
  });

  it("returns 403 for Front Desk", async () => {
    for (const path of ["revenue", "workload", "payments"]) {
      const response = await get("desk", `/api/reports/${path}?from=${day}&to=${day}`);
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: { code: "FORBIDDEN" },
      });
    }
  });
});
