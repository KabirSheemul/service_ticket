import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import { dueBucket, listDues } from "../../src/modules/accounts/dues";
import authRoutes from "../../src/routes/auth/routes";
import duesRoutes from "../../src/routes/accounts/dues/route";

const NOW = new Date("2026-06-15T06:00:00.000Z");

type DueRow = {
  id: string;
  name: string;
  phone: string | null;
  bucket: string;
  totalDue: string;
  ticketCount: number;
};

function daysBefore(days: number): Date {
  return new Date(NOW.getTime() - days * 86_400_000);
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

describe("due buckets", () => {
  it("maps Dhaka calendar ages at the bucket boundaries", () => {
    const cases: [number, string][] = [
      [0, "0-7"],
      [7, "0-7"],
      [8, "8-30"],
      [10, "8-30"],
      [30, "8-30"],
      [31, "31-60"],
      [60, "31-60"],
      [61, "60+"],
    ];
    for (const [age, bucket] of cases) {
      expect(dueBucket(daysBefore(age), NOW)).toBe(bucket);
    }
  });

  it("counts a Dhaka midnight crossing as a calendar day", () => {
    expect(
      dueBucket(
        new Date("2026-06-07T17:30:00.000Z"),
        new Date("2026-06-14T18:30:00.000Z"),
      ),
    ).toBe("8-30");
  });
});

describe("customer dues", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "dues-secret-1";
  let shopId = "";
  let ownerId = "";
  let deliveredId = "";
  let cancelledId = "";
  let app: FastifyInstance;
  const cookies: Record<"own" | "mgr" | "desk", string> = {
    own: "",
    mgr: "",
    desk: "",
  };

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
    await app.register(duesRoutes);

    const shop = await db.shop.create({ data: { name: `ST-027 ${suffix}` } });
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

    const delivered = await db.customer.create({
      data: {
        shopId,
        name: "Delivered Due",
        phonePrimary: "01711111111",
        createdById: ownerId,
      },
    });
    deliveredId = delivered.id;
    const split = await db.customer.create({
      data: { shopId, name: "Split Due", createdById: ownerId },
    });
    const high = await db.customer.create({
      data: { shopId, name: "High Due", createdById: ownerId },
    });
    const cancelled = await db.customer.create({
      data: { shopId, name: "Cancelled Due", createdById: ownerId },
    });
    cancelledId = cancelled.id;
    const deleted = await db.customer.create({
      data: { shopId, name: "Deleted Ticket", createdById: ownerId },
    });
    const zero = await db.customer.create({
      data: { shopId, name: "Zero Due", createdById: ownerId },
    });

    await createTicket(deliveredId, "DEL", "DELIVERED", "1500.00", daysBefore(10));
    await createTicket(deliveredId, "CAN2", "CANCELLED", "999.00", daysBefore(40));
    await createTicket(split.id, "NEW", "RECEIVED", "100.00", daysBefore(2));
    await createTicket(split.id, "OLD", "DELIVERED", "50.00", daysBefore(31));
    await createTicket(high.id, "HIGH", "DELIVERED", "2000.00", NOW);
    await createTicket(cancelledId, "CAN", "CANCELLED", "900.00", daysBefore(3));
    await createTicket(deleted.id, "DEL2", "DELIVERED", "800.00", daysBefore(4), new Date());
    await createTicket(zero.id, "ZERO", "DELIVERED", "0.00", daysBefore(1));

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
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  async function createTicket(
    customerId: string,
    code: string,
    status: "RECEIVED" | "DELIVERED" | "CANCELLED",
    due: string,
    receivedAt: Date,
    deletedAt?: Date,
  ): Promise<void> {
    await db.ticket.create({
      data: {
        shopId,
        ticketNo: `${code}-${suffix}`,
        claimCode: `${code}C-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        status,
        title: code,
        customerId,
        createdById: ownerId,
        dueTotal: due,
        netPayable: due,
        subtotal: due,
        paymentStatus: due === "0.00" ? "PAID" : "UNPAID",
        receivedAt,
        deletedAt: deletedAt ?? null,
      },
    });
  }

  it("lists qualifying dues from tickets", async () => {
    const body = await listDues(shopId, NOW);
    const ids = body.dues.map((row: DueRow) => row.id);
    expect(ids).not.toContain(cancelledId);

    const delivered = body.dues.find((row: DueRow) => row.id === deliveredId);
    expect(delivered).toMatchObject({
      name: "Delivered Due",
      phone: "01711111111",
      bucket: "8-30",
      totalDue: "1500.00",
      ticketCount: 1,
    });

    const split = body.dues.find((row: DueRow) => row.name === "Split Due");
    expect(split).toMatchObject({
      phone: null,
      bucket: "31-60",
      totalDue: "150.00",
      ticketCount: 2,
    });

    expect(body.dues.map((row: DueRow) => row.totalDue)).toEqual([
      "2000.00",
      "1500.00",
      "150.00",
    ]);
    expect(body.dues.map((row: DueRow) => row.name)).toEqual([
      "High Due",
      "Delivered Due",
      "Split Due",
    ]);
  });

  it("lets Owner and Manager read dues and rejects Front Desk", async () => {
    const owner = await app.inject({
      method: "GET",
      url: "/api/accounts/dues",
      headers: { cookie: cookies.own },
    });
    expect(owner.statusCode).toBe(200);
    const ownerBody = owner.json() as { dues: DueRow[] };
    expect(ownerBody.dues.some((row) => row.id === deliveredId && row.totalDue === "1500.00")).toBe(
      true,
    );
    expect(ownerBody.dues.some((row) => row.id === cancelledId)).toBe(false);

    const manager = await app.inject({
      method: "GET",
      url: "/api/accounts/dues",
      headers: { cookie: cookies.mgr },
    });
    expect(manager.statusCode).toBe(200);

    const desk = await app.inject({
      method: "GET",
      url: "/api/accounts/dues",
      headers: { cookie: cookies.desk },
    });
    expect(desk.statusCode).toBe(403);
    expect(desk.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });
});
