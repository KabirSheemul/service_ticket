import "../auth/env";

import crypto from "node:crypto";

import { TicketStatus } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import labelRoutes from "../../src/routes/settings/labels/routes";

type ErrorBody = { error: { code: string; message: string } };

type TagBody = { id: string; label: string; color: string };

type TagList = { tags: TagBody[] };

type StatusBody = { status: string; displayName: string };

type StatusList = { statuses: StatusBody[] };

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

describe("settings labels", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "labels-secret-1";
  let shopId = "";
  let managerId = "";
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};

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
    await app.register(labelRoutes);

    const shop = await db.shop.create({ data: { name: `ST-009 ${suffix}` } });
    shopId = shop.id;

    const users = [
      ["manager-login", "Manager", "MANAGER"],
      ["desk-login", "Desk", "FRONT_DESK"],
    ] as const;
    for (const [name, fullName, role] of users) {
      const user = await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName,
          role,
          passwordHash: await hashPassword(password),
        },
      });
      if (role === "MANAGER") managerId = user.id;
    }
    for (const [key, loginName] of [
      ["manager", "manager-login"],
      ["desk", "desk-login"],
    ] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: `${loginName}-${suffix}`, password },
      });
      expect(response.statusCode).toBe(200);
      const token = sessionToken(cookieHeader(response.headers));
      expect(token).toBeTruthy();
      cookies[key] = `st_session=${token}`;
    }
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.ticketTag.deleteMany({ where: { ticket: { shopId } } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.tagDefinition.deleteMany({ where: { shopId } });
      await db.statusLabel.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function asRole(role: "manager" | "desk") {
    return { cookie: cookies[role] };
  }

  async function postTag(
    role: "manager" | "desk",
    body: Record<string, unknown>,
  ) {
    return app.inject({
      method: "POST",
      url: "/api/settings/labels/tags",
      headers: asRole(role),
      payload: body,
    });
  }

  it("lets a manager create the water-damage tag and writes an audit event", async () => {
    const created = await postTag("manager", {
      label: "water-damage",
      color: "#1D4ED8",
    });
    expect(created.statusCode).toBe(200);
    const body = created.json() as TagBody;
    expect(body.label).toBe("water-damage");
    expect(body.color).toBe("#1D4ED8");
    expect(body.id).toBeTruthy();

    const stored = await db.tagDefinition.findFirst({
      where: { id: body.id, shopId },
    });
    expect(stored?.label).toBe("water-damage");

    const audit = await db.auditEvent.findFirst({
      where: {
        shopId,
        action: "SETTINGS_CHANGED",
        entityType: "tag_definition",
        entityId: body.id,
      },
    });
    expect(audit).toBeTruthy();
  });

  it("returns CONFLICT when the tag label already exists for the shop", async () => {
    const label = `dup-${suffix}`;
    const first = await postTag("manager", { label, color: "#000000" });
    expect(first.statusCode).toBe(200);

    const duplicate = await postTag("manager", { label, color: "blue" });
    expect(duplicate.statusCode).toBe(409);
    expect((duplicate.json() as ErrorBody).error.code).toBe("CONFLICT");

    const count = await db.tagDefinition.count({ where: { shopId, label } });
    expect(count).toBe(1);
  });

  it("accepts a color token and rejects an invalid color", async () => {
    const ok = await postTag("manager", {
      label: `rush-${suffix}`,
      color: "amber",
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as TagBody).color).toBe("amber");

    const bad = await postTag("manager", {
      label: `bad-${suffix}`,
      color: "red!",
    });
    expect(bad.statusCode).toBe(400);
    expect((bad.json() as ErrorBody).error.code).toBe("VALIDATION");
  });

  it("lets READY display as Ready for pickup and falls back to the enum text", async () => {
    const before = await app.inject({
      method: "GET",
      url: "/api/settings/labels/statuses",
      headers: asRole("manager"),
    });
    expect(before.statusCode).toBe(200);
    const initial = before.json() as StatusList;
    const values = Object.values(TicketStatus);
    expect(initial.statuses).toHaveLength(values.length);
    for (const status of values) {
      const row = initial.statuses.find((item) => item.status === status);
      expect(row?.displayName).toBe(status);
    }

    const saved = await app.inject({
      method: "PUT",
      url: "/api/settings/labels/statuses",
      headers: asRole("manager"),
      payload: { status: "READY", displayName: "Ready for pickup" },
    });
    expect(saved.statusCode).toBe(200);
    expect((saved.json() as StatusBody).displayName).toBe("Ready for pickup");

    const after = await app.inject({
      method: "GET",
      url: "/api/settings/labels/statuses",
      headers: asRole("manager"),
    });
    const rows = (after.json() as StatusList).statuses;
    expect(rows.find((item) => item.status === "READY")?.displayName).toBe(
      "Ready for pickup",
    );
    expect(rows.find((item) => item.status === "RECEIVED")?.displayName).toBe(
      "RECEIVED",
    );

    const audit = await db.auditEvent.findFirst({
      where: {
        shopId,
        action: "SETTINGS_CHANGED",
        entityType: "status_label",
      },
    });
    expect(audit).toBeTruthy();
  });

  it("returns 403 when Front Desk posts a tag", async () => {
    const response = await postTag("desk", {
      label: `desk-${suffix}`,
      color: "#112233",
    });
    expect(response.statusCode).toBe(403);
    expect((response.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const stored = await db.tagDefinition.findFirst({
      where: { shopId, label: `desk-${suffix}` },
    });
    expect(stored).toBeNull();
  });

  it("deletes a tag definition while a ticket tag row still exists", async () => {
    const created = await postTag("manager", {
      label: `loaner-${suffix}`,
      color: "green",
    });
    expect(created.statusCode).toBe(200);
    const tag = created.json() as TagBody;

    const customer = await db.customer.create({
      data: { shopId, name: `ST-009 ${suffix}` },
    });
    const ticket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `T-${suffix}`,
        claimCode: `C-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        title: "Screen",
        customerId: customer.id,
        createdById: managerId,
      },
    });
    await db.ticketTag.create({
      data: { ticketId: ticket.id, tag: tag.label },
    });

    const auditWhere = {
      shopId,
      action: "SETTINGS_CHANGED",
      entityType: "tag_definition",
      entityId: tag.id,
    };
    const auditsBefore = await db.auditEvent.count({ where: auditWhere });

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/settings/labels/tags/${tag.id}`,
      headers: asRole("manager"),
    });
    expect(deleted.statusCode).toBe(200);
    expect((deleted.json() as { id: string }).id).toBe(tag.id);
    expect(await db.auditEvent.count({ where: auditWhere })).toBe(
      auditsBefore + 1,
    );

    expect(
      await db.tagDefinition.findFirst({ where: { id: tag.id, shopId } }),
    ).toBeNull();
    expect(
      await db.ticketTag.count({
        where: { ticketId: ticket.id, tag: tag.label },
      }),
    ).toBe(1);
  });
});
