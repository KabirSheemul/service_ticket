import "../auth/env";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { TicketStatus } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import type { SessionPayload } from "../../src/modules/auth/schemas";
import {
  getDashboard,
  type DashboardCounts,
} from "../../src/modules/dashboard/service";
import authRoutes from "../../src/routes/auth/routes";
import dashboardRoutes from "../../src/routes/dashboard/route";

const NOW = new Date("2026-06-15T10:00:00.000+06:00");
const YESTERDAY = new Date("2026-06-14T10:00:00.000+06:00");
const TOMORROW = new Date("2026-06-16T10:00:00.000+06:00");

const SHOP_COUNTS: DashboardCounts = {
  intakeToday: 1,
  ready: 1,
  deliveredToday: 1,
  slaBreach: 2,
  mine: { open: 0, slaBreach: 0 },
};

type ErrorBody = { error: { code: string; message: string } };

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

describe("operations dashboard", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "dashboard-secret-1";
  let shopId = "";
  let emptyShopId = "";
  let otherShopId = "";
  let ownerId = "";
  let deskId = "";
  let techId = "";
  let customerId = "";
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};

  function asActor(userId: string, role: string, shop: string): SessionPayload {
    return {
      user: { id: userId, username: role, fullName: role, role },
      shop: { id: shop, name: "Shop" },
      permissions: ["dashboard.view"],
    };
  }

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
    await app.register(dashboardRoutes);

    const shop = await db.shop.create({ data: { name: `ST-025 ${suffix}` } });
    shopId = shop.id;
    const empty = await db.shop.create({ data: { name: `ST-025 empty ${suffix}` } });
    emptyShopId = empty.id;
    const other = await db.shop.create({ data: { name: `ST-025 other ${suffix}` } });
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
    const desk = await db.user.create({
      data: {
        shopId,
        username: `desk-${suffix}`,
        fullName: "Front Desk",
        role: "FRONT_DESK",
        passwordHash: await hashPassword(password),
      },
    });
    deskId = desk.id;
    const tech = await db.user.create({
      data: {
        shopId,
        username: `tech-${suffix}`,
        fullName: "Tech",
        role: "TECHNICIAN",
        passwordHash: await hashPassword(password),
      },
    });
    techId = tech.id;

    const customer = await db.customer.create({
      data: { shopId, name: `Customer ${suffix}`, createdById: ownerId },
    });
    customerId = customer.id;
    const otherCustomer = await db.customer.create({
      data: { shopId: otherShopId, name: `Other ${suffix}`, createdById: ownerId },
    });

    let n = 0;
    async function seed(row: {
      shop?: string;
      customer?: string;
      status?: TicketStatus;
      receivedAt: Date;
      promisedAt?: Date | null;
      deliveredAt?: Date | null;
      assignedToId?: string | null;
      deletedAt?: Date | null;
    }): Promise<void> {
      n += 1;
      await db.ticket.create({
        data: {
          shopId: row.shop ?? shopId,
          customerId: row.customer ?? customerId,
          createdById: ownerId,
          ticketNo: `ST025-${suffix}-${n}`,
          claimCode: `G${suffix}${n}`,
          ticketType: "SERVICE_HARDWARE",
          title: "Job",
          status: row.status ?? "RECEIVED",
          receivedAt: row.receivedAt,
          promisedAt: row.promisedAt ?? null,
          deliveredAt: row.deliveredAt ?? null,
          assignedToId: row.assignedToId ?? null,
          deletedAt: row.deletedAt ?? null,
        },
      });
    }

    await seed({ receivedAt: NOW });
    await seed({ receivedAt: YESTERDAY, promisedAt: YESTERDAY });
    await seed({
      receivedAt: YESTERDAY,
      status: "DELIVERED",
      promisedAt: YESTERDAY,
      deliveredAt: NOW,
    });
    await seed({ receivedAt: YESTERDAY, status: "READY", promisedAt: TOMORROW });
    await seed({
      receivedAt: YESTERDAY,
      promisedAt: YESTERDAY,
      assignedToId: techId,
    });
    await seed({
      receivedAt: YESTERDAY,
      status: "CANCELLED",
      promisedAt: YESTERDAY,
    });
    await seed({
      receivedAt: YESTERDAY,
      status: "UNCLAIMED",
      promisedAt: YESTERDAY,
    });
    await seed({ receivedAt: NOW, deletedAt: NOW });
    await seed({
      receivedAt: YESTERDAY,
      status: "DIAGNOSING",
      promisedAt: TOMORROW,
      assignedToId: techId,
    });
    await seed({
      shop: otherShopId,
      customer: otherCustomer.id,
      receivedAt: NOW,
      promisedAt: YESTERDAY,
    });

    for (const name of ["own", "desk"]) {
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
    const ids = [shopId, emptyShopId, otherShopId].filter((id) => id !== "");
    if (ids.length > 0) {
      await db.ticket.deleteMany({ where: { shopId: { in: ids } } });
      await db.auditEvent.deleteMany({ where: { shopId: { in: ids } } });
      await db.session.deleteMany({ where: { user: { shopId: { in: ids } } } });
      await db.customer.deleteMany({ where: { shopId: { in: ids } } });
      await db.user.deleteMany({ where: { shopId: { in: ids } } });
      await db.shop.deleteMany({ where: { id: { in: ids } } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  it("counts today's intake from the injected clock", async () => {
    const body = await getDashboard(asActor(ownerId, "OWNER", shopId), NOW);
    expect(body.intakeToday).toBe(1);
    expect(body).toEqual(SHOP_COUNTS);
  });

  it("counts a received ticket promised yesterday as a breach", async () => {
    const body = await getDashboard(asActor(ownerId, "OWNER", shopId), NOW);
    expect(body.slaBreach).toBe(2);
  });

  it("does not count a delivered ticket as a breach", async () => {
    const body = await getDashboard(asActor(ownerId, "OWNER", shopId), NOW);
    expect(body.deliveredToday).toBe(1);
    expect(body.slaBreach).toBe(2);
    expect(body.ready).toBe(1);
  });

  it("limits mine to the current user's assigned open tickets", async () => {
    const body = await getDashboard(asActor(techId, "TECHNICIAN", shopId), NOW);
    expect(body.intakeToday).toBe(SHOP_COUNTS.intakeToday);
    expect(body.ready).toBe(SHOP_COUNTS.ready);
    expect(body.deliveredToday).toBe(SHOP_COUNTS.deliveredToday);
    expect(body.slaBreach).toBe(SHOP_COUNTS.slaBreach);
    expect(body.mine).toEqual({ open: 2, slaBreach: 1 });
  });

  it("returns zeroes for an empty shop", async () => {
    const body = await getDashboard(asActor(ownerId, "OWNER", emptyShopId), NOW);
    expect(body).toEqual({
      intakeToday: 0,
      ready: 0,
      deliveredToday: 0,
      slaBreach: 0,
      mine: { open: 0, slaBreach: 0 },
    });
  });

  it("lets the owner and front desk load the API", async () => {
    const missing = await app.inject({ method: "GET", url: "/api/dashboard" });
    expect(missing.statusCode).toBe(401);
    expect((missing.json() as ErrorBody).error.code).toBe("UNAUTHORIZED");

    const ownerResponse = await app.inject({
      method: "GET",
      url: "/api/dashboard",
      headers: { cookie: cookies.own },
    });
    expect(ownerResponse.statusCode).toBe(200);
    expect(ownerResponse.json()).toEqual(
      await getDashboard(asActor(ownerId, "OWNER", shopId), new Date()),
    );

    const deskResponse = await app.inject({
      method: "GET",
      url: "/api/dashboard",
      headers: { cookie: cookies.desk },
    });
    expect(deskResponse.statusCode).toBe(200);
    expect(deskResponse.json()).toEqual(
      await getDashboard(asActor(deskId, "FRONT_DESK", shopId), new Date()),
    );
  });

  it("keeps the server page contract for the four figures and technician row", () => {
    const page = fs.readFileSync(
      path.resolve(process.cwd(), "../frontend/src/app/(app)/dashboard/page.tsx"),
      "utf8",
    );
    expect(page).not.toMatch(/["']use client["']/);
    expect(page).toMatch(/\/api\/auth\/session/);
    expect(page).toMatch(/dashboard\.view/);
    expect(page).toMatch(/Access denied/);
    expect(page).toMatch(/\/api\/dashboard/);
    expect(page).toMatch(/Today's intake/);
    expect(page).toMatch(/Delivered today/);
    expect(page).toMatch(/SLA breaches/);
    expect(page).toMatch(/Assigned to me/);
    expect(page).toMatch(/TECHNICIAN/);
    expect(page).toMatch(/\/tickets\?status=READY/);
    expect(page).toMatch(/\/tickets\?status=DELIVERED/);
    expect(page).toMatch(/assignedToId/);
    expect(page).toMatch(/flex-wrap/);
    expect(page).toMatch(/min-w-\[10\.5rem\]/);
  });
});
