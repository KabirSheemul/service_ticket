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
import { localStorage } from "../../src/lib/storage";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<{ default?: unknown }>>;
  }
}

const routeLoaders = import.meta.glob("../../src/routes/**/*.ts");

async function registerRoutes(app: FastifyInstance): Promise<void> {
  for (const load of Object.values(routeLoaders)) {
    const mod = await load();
    if (typeof mod.default === "function") {
      await app.register(mod.default as (instance: FastifyInstance) => Promise<void>);
    }
  }
}

type ErrorBody = { error: { code: string; message: string } };

type TicketBody = { id: string; version: number };

type AttachmentBody = {
  attachment: {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  };
};

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const webp = Buffer.from("RIFF\x00\x00\x00\x00WEBP", "latin1");

function repoRoot(): string {
  let dir = process.cwd();
  while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("pnpm-workspace.yaml not found");
    dir = parent;
  }
  return dir;
}

function cookieHeader(headers: Record<string, unknown>): string {
  const raw = headers["set-cookie"];
  if (Array.isArray(raw)) return raw.join("\n");
  return typeof raw === "string" ? raw : "";
}

function sessionCookie(header: string): string {
  const match = /(?:^|\n)st_session=([^;\n]*)/.exec(header);
  if (!match?.[1]) throw new Error("missing session cookie");
  return `st_session=${decodeURIComponent(match[1])}`;
}

function filePart(filename: string, mime: string, bytes: Buffer) {
  const boundary = "----st016boundary";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
      "utf8",
    ),
    bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
  ]);
  return {
    payload,
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

describe("ticket attachments and intake extras", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "attach-secret-1";
  let shopId = "";
  let otherShopId = "";
  let ownerCookie = "";
  let otherCookie = "";
  let customerId = "";
  let app: FastifyInstance;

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
    await registerRoutes(app);

    const shop = await db.shop.create({ data: { name: `ST-016 ${suffix}` } });
    shopId = shop.id;
    const other = await db.shop.create({ data: { name: `ST-016 other ${suffix}` } });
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
    const otherUser = await db.user.create({
      data: {
        shopId: otherShopId,
        username: `other-${suffix}`,
        fullName: "Other",
        role: "OWNER",
        passwordHash: await hashPassword(password),
      },
    });
    const customer = await db.customer.create({
      data: {
        shopId,
        name: `Customer ${suffix}`,
        phonePrimary: `01816${suffix}`,
        createdById: owner.id,
      },
    });
    customerId = customer.id;

    for (const [name, shopUser] of [
      ["own", owner],
      ["other", otherUser],
    ] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: shopUser.username, password },
      });
      expect(response.statusCode).toBe(200);
      const cookie = sessionCookie(cookieHeader(response.headers));
      if (name === "own") ownerCookie = cookie;
      else otherCookie = cookie;
    }
  }, 60_000);

  afterAll(async () => {
    const shops = [shopId, otherShopId].filter(Boolean);
    if (shops.length > 0) {
      const stored = await db.ticketAttachment.findMany({
        where: { ticket: { shopId: { in: shops } } },
        select: { fileKey: true },
      });
      const storage = localStorage();
      for (const row of stored) {
        await storage.delete(row.fileKey);
      }
      await db.ticketAttachment.deleteMany({ where: { ticket: { shopId: { in: shops } } } });
      await db.ticket.deleteMany({ where: { shopId: { in: shops } } });
      await db.ticketDailyCounter.deleteMany({ where: { shopId: { in: shops } } });
      await db.customer.deleteMany({ where: { shopId: { in: shops } } });
      await db.auditEvent.deleteMany({ where: { shopId: { in: shops } } });
      await db.session.deleteMany({ where: { user: { shopId: { in: shops } } } });
      await db.user.deleteMany({ where: { shopId: { in: shops } } });
      await db.shop.deleteMany({ where: { id: { in: shops } } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  async function createSale(): Promise<TicketBody> {
    const response = await app.inject({
      method: "POST",
      url: "/api/tickets",
      headers: { cookie: ownerCookie },
      payload: {
        customerId,
        ticketType: "SALE_PRODUCT",
        title: `Sale ${suffix} ${crypto.randomBytes(2).toString("hex")}`,
      },
    });
    expect(response.statusCode).toBe(200);
    return response.json() as TicketBody;
  }

  function upload(ticketId: string, filename: string, mime: string, bytes: Buffer, cookie = ownerCookie) {
    const part = filePart(filename, mime, bytes);
    return app.inject({
      method: "POST",
      url: `/api/tickets/${ticketId}/attachments`,
      headers: { ...part.headers, cookie },
      payload: part.payload,
    });
  }

  it("stores a jpeg, lists it, and streams it to a logged-in reader", async () => {
    const ticket = await createSale();
    const response = await upload(ticket.id, "phone.jpg", "image/jpeg", jpeg);
    expect(response.statusCode).toBe(200);
    const body = response.json() as AttachmentBody;
    expect(body.attachment).toMatchObject({
      fileName: "phone.jpg",
      mimeType: "image/jpeg",
      sizeBytes: jpeg.length,
    });

    const row = await db.ticketAttachment.findFirst({ where: { ticketId: ticket.id } });
    expect(row?.fileKey.startsWith(`tickets/${ticket.id}/`)).toBe(true);
    const stored = path.join(repoRoot(), "data", "uploads", row?.fileKey ?? "");
    expect(fs.existsSync(stored)).toBe(true);
    expect(Buffer.compare(await localStorage().get(row?.fileKey ?? ""), jpeg)).toBe(0);

    const audits = await db.auditEvent.count({
      where: { ticketId: ticket.id, action: "TICKET_ATTACHMENT_ADDED" },
    });
    expect(audits).toBe(1);

    const list = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticket.id}/attachments`,
      headers: { cookie: ownerCookie },
    });
    expect(list.statusCode).toBe(200);
    const listed = list.json() as { attachments: AttachmentBody["attachment"][] };
    expect(listed.attachments).toEqual([
      expect.objectContaining({
        id: body.attachment.id,
        fileName: "phone.jpg",
        mimeType: "image/jpeg",
        sizeBytes: jpeg.length,
      }),
    ]);

    const file = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticket.id}/attachments/${body.attachment.id}`,
      headers: { cookie: ownerCookie },
    });
    expect(file.statusCode).toBe(200);
    expect(String(file.headers["content-type"])).toMatch(/image\/jpeg/);
    expect(Buffer.compare(file.rawPayload, jpeg)).toBe(0);

    const hidden = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticket.id}/attachments`,
      headers: { cookie: otherCookie },
    });
    expect(hidden.statusCode).toBe(404);
    expect((hidden.json() as ErrorBody).error.code).toBe("NOT_FOUND");
  });

  it("accepts png and webp uploads", async () => {
    const ticket = await createSale();
    for (const [filename, mime, bytes] of [
      ["phone.png", "image/png", png],
      ["phone.webp", "image/webp", webp],
    ] as const) {
      const response = await upload(ticket.id, filename, mime, bytes);
      expect(response.statusCode).toBe(200);
      expect((response.json() as AttachmentBody).attachment.mimeType).toBe(mime);
    }
    const count = await db.ticketAttachment.count({ where: { ticketId: ticket.id } });
    expect(count).toBe(2);
  });

  it("rejects a pdf and a file over 5 MB", async () => {
    const ticket = await createSale();
    const pdf = await upload(ticket.id, "note.pdf", "application/pdf", Buffer.from("%PDF-1.4\n"));
    expect(pdf.statusCode).toBe(400);
    expect((pdf.json() as ErrorBody).error.code).toBe("VALIDATION");

    const oversize = await upload(
      ticket.id,
      "huge.jpg",
      "image/jpeg",
      Buffer.alloc(5 * 1024 * 1024 + 1, 0xff),
    );
    expect(oversize.statusCode).toBe(400);
    expect((oversize.json() as ErrorBody).error.code).toBe("VALIDATION");

    const count = await db.ticketAttachment.count({ where: { ticketId: ticket.id } });
    expect(count).toBe(0);
  });

  it("keeps accessory flags and condition notes after the form PATCH", async () => {
    const ticket = await createSale();
    const accessoriesJson = {
      simTray: true,
      sim: false,
      sd: true,
      cover: false,
      charger: true,
    };
    const patched = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${ticket.id}`,
      headers: { cookie: ownerCookie },
      payload: {
        version: ticket.version,
        accessoriesJson,
        conditionNotes: "Hairline scratch on the glass",
      },
    });
    expect(patched.statusCode).toBe(200);
    const row = await db.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.accessoriesJson).toEqual(accessoriesJson);
    expect(row?.conditionNotes).toBe("Hairline scratch on the glass");
  });

  it("returns 401 for an anonymous file GET", async () => {
    const ticket = await createSale();
    const uploaded = await upload(ticket.id, "phone.jpg", "image/jpeg", jpeg);
    expect(uploaded.statusCode).toBe(200);
    const attachmentId = (uploaded.json() as AttachmentBody).attachment.id;

    const open = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticket.id}/attachments/${attachmentId}`,
    });
    expect(open.statusCode).toBe(401);
    expect((open.json() as ErrorBody).error.code).toBe("UNAUTHORIZED");
  });
});
