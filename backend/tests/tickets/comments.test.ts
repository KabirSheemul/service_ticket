import "../auth/env";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import { assertTicketUpdate } from "../../src/modules/tickets/comments";
import authRoutes from "../../src/routes/auth/routes";
import commentRoutes from "../../src/routes/tickets/[id]/comments/route";
import ticketItemRoutes from "../../src/routes/tickets/[id]/route";
import tagRoutes from "../../src/routes/tickets/[id]/tags/route";
import ticketRoutes from "../../src/routes/tickets/route";

type ErrorBody = { error: { code: string; message: string } };
type CommentBody = { id: string; body: string; isInternal: boolean };
type CommentList = { comments: CommentBody[] };
type TagBody = { tags: string[] };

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

describe("assertTicketUpdate", () => {
  it("returns 403 for a role without ticket.update and allows Front Desk", () => {
    let thrown: unknown;
    try {
      assertTicketUpdate("VIEWER");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe("FORBIDDEN");
    expect((thrown as AppError).status).toBe(403);
    expect(() => assertTicketUpdate("FRONT_DESK")).not.toThrow();
  });
});

describe("ticket comments and tags", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "ticket-secret-1";
  let shopId = "";
  let app: FastifyInstance;
  let cookie = "";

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
    await app.register(ticketRoutes);
    await app.register(ticketItemRoutes);
    await app.register(commentRoutes);
    await app.register(tagRoutes);

    const shop = await db.shop.create({ data: { name: `ST-015 ${suffix}` } });
    shopId = shop.id;
    const user = await db.user.create({
      data: {
        shopId,
        username: `desk-${suffix}`,
        fullName: "Front Desk",
        role: "FRONT_DESK",
        passwordHash: await hashPassword(password),
      },
    });
    await db.customer.create({
      data: {
        shopId,
        name: `Customer ${suffix}`,
        phonePrimary: `01819${suffix}`,
        createdById: user.id,
      },
    });

    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: `desk-${suffix}`, password },
    });
    expect(login.statusCode).toBe(200);
    const token = sessionToken(cookieHeader(login.headers));
    expect(token).toBeTruthy();
    cookie = `st_session=${token}`;
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.ticketComment.deleteMany({ where: { ticket: { shopId } } });
      await db.ticketTag.deleteMany({ where: { ticket: { shopId } } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.ticketDailyCounter.deleteMany({ where: { shopId } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  async function createTicket(): Promise<string> {
    const customer = await db.customer.findFirstOrThrow({ where: { shopId } });
    const response = await app.inject({
      method: "POST",
      url: "/api/tickets",
      headers: { cookie },
      payload: {
        customerId: customer.id,
        ticketType: "SALE_PRODUCT",
        title: `Tags ${suffix} ${crypto.randomBytes(2).toString("hex")}`,
      },
    });
    expect(response.statusCode).toBe(200);
    return (response.json() as { id: string }).id;
  }

  it("persists internal and public comments as visually distinct notes", async () => {
    const ticketId = await createTicket();
    const internal = await app.inject({
      method: "POST",
      url: `/api/tickets/${ticketId}/comments`,
      headers: { cookie },
      payload: { body: "Shop only" },
    });
    expect(internal.statusCode).toBe(200);
    expect((internal.json() as CommentBody).isInternal).toBe(true);

    const pub = await app.inject({
      method: "POST",
      url: `/api/tickets/${ticketId}/comments`,
      headers: { cookie },
      payload: { body: "For the customer", isInternal: false },
    });
    expect(pub.statusCode).toBe(200);
    expect((pub.json() as CommentBody).isInternal).toBe(false);

    const listed = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticketId}/comments`,
      headers: { cookie },
    });
    expect(listed.statusCode).toBe(200);
    const comments = (listed.json() as CommentList).comments;
    expect(comments.map((comment) => comment.isInternal).sort()).toEqual([false, true]);

    const rows = await db.ticketComment.findMany({ where: { ticketId } });
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.body === "Shop only")?.isInternal).toBe(true);
    expect(rows.find((row) => row.body === "For the customer")?.isInternal).toBe(false);
    expect(
      await db.auditEvent.count({
        where: { ticketId, action: "TICKET_COMMENTED" },
      }),
    ).toBe(2);

    const source = fs.readFileSync(
      path.resolve(__dirname, "../../../frontend/src/features/tickets/tags-comments.tsx"),
      "utf8",
    );
    expect(source).toContain("Internal — not printed");
    expect(source).toContain("Customer note");
  });

  it("lets Front Desk comment", async () => {
    const ticketId = await createTicket();
    const response = await app.inject({
      method: "POST",
      url: `/api/tickets/${ticketId}/comments`,
      headers: { cookie },
      payload: { body: "Desk note", isInternal: true },
    });
    expect(response.statusCode).toBe(200);
    const row = await db.ticketComment.findFirst({
      where: { ticketId, body: "Desk note" },
    });
    expect(row).toBeTruthy();
    expect(row?.isInternal).toBe(true);
  });

  it("returns VALIDATION for an empty comment body", async () => {
    const ticketId = await createTicket();
    for (const body of ["", "   "]) {
      const response = await app.inject({
        method: "POST",
        url: `/api/tickets/${ticketId}/comments`,
        headers: { cookie },
        payload: { body, isInternal: true },
      });
      expect(response.statusCode).toBe(400);
      expect((response.json() as ErrorBody).error.code).toBe("VALIDATION");
    }
    expect(await db.ticketComment.count({ where: { ticketId } })).toBe(0);
  });

  it("removes a tag omitted from the replacement set", async () => {
    const ticketId = await createTicket();
    const first = await app.inject({
      method: "PUT",
      url: `/api/tickets/${ticketId}/tags`,
      headers: { cookie },
      payload: { tags: ["Keep Me", "Drop Me"] },
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as TagBody).tags.sort()).toEqual(["drop-me", "keep-me"]);

    const second = await app.inject({
      method: "PUT",
      url: `/api/tickets/${ticketId}/tags`,
      headers: { cookie },
      payload: { tags: ["keep-me"] },
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as TagBody).tags).toEqual(["keep-me"]);

    const rows = await db.ticketTag.findMany({ where: { ticketId } });
    expect(rows.map((row) => row.tag)).toEqual(["keep-me"]);
    expect(
      await db.auditEvent.count({
        where: { ticketId, action: "TICKET_TAGS_CHANGED" },
      }),
    ).toBe(2);
  });

  it("persists priority through PATCH { priority, version }", async () => {
    const ticketId = await createTicket();
    const loaded = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticketId}`,
      headers: { cookie },
    });
    expect(loaded.statusCode).toBe(200);
    const current = loaded.json() as { priority: string; version: number };
    expect(current.priority).toBe("NORMAL");

    const patched = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${ticketId}`,
      headers: { cookie },
      payload: { priority: "RUSH", version: current.version },
    });
    expect(patched.statusCode).toBe(200);
    const body = patched.json() as { priority: string; version: number };
    expect(body.priority).toBe("RUSH");
    expect(body.version).toBe(current.version + 1);
    expect((await db.ticket.findFirst({ where: { id: ticketId } }))?.priority).toBe("RUSH");

    const source = fs.readFileSync(
      path.resolve(__dirname, "../../../frontend/src/features/tickets/tags-comments.tsx"),
      "utf8",
    );
    expect(source).toContain("priority");
  });
});
