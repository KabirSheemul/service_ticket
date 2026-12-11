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
import authRoutes from "../../src/routes/auth/routes";
import customerRoutes from "../../src/routes/customers/routes";

type ErrorBody = { error: { code: string; message: string } };

type CustomerBody = {
  id: string;
  name: string;
  phonePrimary: string | null;
  phoneAlt: string | null;
  customerType: "WALK_IN" | "VENDOR" | "CORPORATE";
  dueBalance: string;
  warning?: string;
};

type CustomerList = { customers: CustomerBody[] };

type CustomerDetail = CustomerBody & {
  notes: string | null;
  tickets: {
    id: string;
    ticketNo: string;
    title: string;
    status: string;
    dueTotal: string;
    receivedAt: string;
  }[];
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

describe("customers", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "customer-secret-1";
  let shopId = "";
  let otherShopId = "";
  let ownerId = "";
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
    await app.register(customerRoutes);

    const shop = await db.shop.create({ data: { name: `ST-004 ${suffix}` } });
    shopId = shop.id;
    const other = await db.shop.create({ data: { name: `ST-004 other ${suffix}` } });
    otherShopId = other.id;
    await db.shopSettings.create({ data: { shopId, allowWalkinWithoutPhone: true } });

    const users = [
      ["own", "OWNER"],
      ["desk", "FRONT_DESK"],
      ["tech", "TECHNICIAN"],
    ] as const;
    for (const [name, role] of users) {
      const user = await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName: name,
          role,
          passwordHash: await hashPassword(password),
        },
      });
      if (role === "OWNER") ownerId = user.id;
    }
    for (const name of ["own", "desk", "tech"]) {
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
    const shops = [shopId, otherShopId].filter(Boolean);
    if (shops.length > 0) {
      await db.payment.deleteMany({ where: { shopId: { in: shops } } });
      await db.ticket.deleteMany({ where: { shopId: { in: shops } } });
      await db.customer.deleteMany({ where: { shopId: { in: shops } } });
      await db.auditEvent.deleteMany({ where: { shopId: { in: shops } } });
      await db.session.deleteMany({ where: { user: { shopId: { in: shops } } } });
      await db.shopSettings.deleteMany({ where: { shopId: { in: shops } } });
      await db.user.deleteMany({ where: { shopId: { in: shops } } });
      await db.shop.deleteMany({ where: { id: { in: shops } } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function asRole(role: "own" | "desk" | "tech") {
    return { cookie: cookies[role] };
  }

  async function createCustomer(
    role: "own" | "desk" | "tech",
    body: Record<string, unknown>,
  ) {
    return app.inject({
      method: "POST",
      url: "/api/customers",
      headers: asRole(role),
      payload: body,
    });
  }

  it("creates walk-in, vendor, and corporate customers and warns on a duplicate phone", async () => {
    const walk = await createCustomer("own", {
      name: `Walk ${suffix}`,
      phonePrimary: `01711${suffix}`,
      customerType: "WALK_IN",
    });
    expect(walk.statusCode).toBe(200);
    const walkBody = walk.json() as CustomerBody;
    expect(walkBody.customerType).toBe("WALK_IN");
    expect(walkBody.warning).toBeUndefined();
    expect(walkBody.dueBalance).toBe("0.00");

    const vendor = await createCustomer("desk", {
      name: `Vendor ${suffix}`,
      phonePrimary: `01811${suffix}`,
      customerType: "VENDOR",
    });
    expect(vendor.statusCode).toBe(200);
    expect((vendor.json() as CustomerBody).customerType).toBe("VENDOR");

    const corporate = await createCustomer("own", {
      name: `Corp ${suffix}`,
      phonePrimary: `01911${suffix}`,
      customerType: "CORPORATE",
    });
    expect(corporate.statusCode).toBe(200);
    expect((corporate.json() as CustomerBody).customerType).toBe("CORPORATE");

    const duplicate = await createCustomer("own", {
      name: `Walk copy ${suffix}`,
      phonePrimary: `01711${suffix}`,
      customerType: "WALK_IN",
    });
    expect(duplicate.statusCode).toBe(200);
    const duplicateBody = duplicate.json() as CustomerBody;
    expect(duplicateBody.warning).toBe("PHONE_EXISTS");
    expect(duplicateBody.id).not.toBe(walkBody.id);

    const before = await db.customer.count({
      where: { shopId, phonePrimary: `01711${suffix}` },
    });
    const rejected = await createCustomer("own", {
      name: `Walk rejected ${suffix}`,
      phonePrimary: `01711${suffix}`,
      customerType: "WALK_IN",
      rejectDuplicatePhone: true,
    });
    expect(rejected.statusCode).toBe(409);
    expect((rejected.json() as ErrorBody).error.code).toBe("CONFLICT");
    const after = await db.customer.count({
      where: { shopId, phonePrimary: `01711${suffix}` },
    });
    expect(after).toBe(before);

    const created = await db.auditEvent.findFirst({
      where: { shopId, action: "CUSTOMER_CREATED", entityId: walkBody.id },
    });
    expect(created?.entityType).toBe("customer");
  });

  it("requires a phone only when the shop setting says so", async () => {
    await db.shopSettings.update({
      where: { shopId },
      data: { allowWalkinWithoutPhone: false },
    });
    const missing = await createCustomer("own", {
      name: `No phone ${suffix}`,
      customerType: "WALK_IN",
    });
    expect(missing.statusCode).toBe(400);
    expect((missing.json() as ErrorBody).error.code).toBe("VALIDATION");

    await db.shopSettings.update({
      where: { shopId },
      data: { allowWalkinWithoutPhone: true },
    });
    const allowed = await createCustomer("own", {
      name: `Blank phone ${suffix}`,
      customerType: "WALK_IN",
    });
    expect(allowed.statusCode).toBe(200);
    expect((allowed.json() as CustomerBody).phonePrimary).toBeNull();
  });

  it("reuses a phone after soft delete and hides that customer from search", async () => {
    const phone = `01611${suffix}`;
    const created = await createCustomer("own", {
      name: `Reuse ${suffix}`,
      phonePrimary: phone,
      customerType: "WALK_IN",
    });
    const id = (created.json() as CustomerBody).id;
    const removed = await app.inject({
      method: "POST",
      url: `/api/customers/${id}/delete`,
      headers: asRole("own"),
    });
    expect(removed.statusCode).toBe(200);

    const again = await createCustomer("own", {
      name: `Reuse next ${suffix}`,
      phonePrimary: phone,
      customerType: "WALK_IN",
    });
    expect(again.statusCode).toBe(200);
    expect((again.json() as CustomerBody).warning).toBeUndefined();

    const listed = await app.inject({
      method: "GET",
      url: `/api/customers?q=${encodeURIComponent(phone)}`,
      headers: asRole("own"),
    });
    expect(listed.statusCode).toBe(200);
    const ids = (listed.json() as CustomerList).customers.map((row) => row.id);
    expect(ids).toContain((again.json() as CustomerBody).id);
    expect(ids).not.toContain(id);

    const hidden = await app.inject({
      method: "GET",
      url: `/api/customers/${id}`,
      headers: asRole("own"),
    });
    expect(hidden.statusCode).toBe(404);

    const audit = await db.auditEvent.findFirst({
      where: { shopId, action: "CUSTOMER_DELETED", entityId: id },
    });
    expect(audit).toBeTruthy();

    const denied = await app.inject({
      method: "POST",
      url: `/api/customers/${(again.json() as CustomerBody).id}/delete`,
      headers: asRole("desk"),
    });
    expect(denied.statusCode).toBe(403);
    expect((denied.json() as ErrorBody).error.code).toBe("FORBIDDEN");
  });

  it("searches by phone prefix, alt phone, and partial name within the shop", async () => {
    const marker = `Find${suffix}`;
    const primary = await createCustomer("own", {
      name: `${marker} Rahim`,
      phonePrimary: `01510${suffix}`,
      phoneAlt: `01520${suffix}`,
      customerType: "WALK_IN",
    });
    const primaryId = (primary.json() as CustomerBody).id;
    const outsider = await db.customer.create({
      data: {
        shopId: otherShopId,
        name: `${marker} Other`,
        phonePrimary: `01510${suffix}`,
      },
    });

    for (const query of [`01510`, `01520${suffix}`, marker.slice(0, 6)]) {
      const response = await app.inject({
        method: "GET",
        url: `/api/customers?q=${encodeURIComponent(query)}`,
        headers: asRole("own"),
      });
      expect(response.statusCode).toBe(200);
      const ids = (response.json() as CustomerList).customers.map((row) => row.id);
      expect(ids).toContain(primaryId);
      expect(ids).not.toContain(outsider.id);
      expect(ids.length).toBeLessThanOrEqual(20);
    }

    const partial = await app.inject({
      method: "GET",
      url: `/api/customers?q=${encodeURIComponent("rah")}`,
      headers: asRole("own"),
    });
    const partialIds = (partial.json() as CustomerList).customers.map((row) => row.id);
    expect(partialIds).toContain(primaryId);

    for (let index = 0; index < 21; index += 1) {
      await createCustomer("own", {
        name: `Cap${suffix} ${index}`,
        phonePrimary: `014${suffix}${index.toString().padStart(2, "0")}`,
        customerType: "WALK_IN",
      });
    }
    const capped = await app.inject({
      method: "GET",
      url: `/api/customers?q=${encodeURIComponent(`Cap${suffix}`)}`,
      headers: asRole("own"),
    });
    expect((capped.json() as CustomerList).customers).toHaveLength(20);

    const anonymous = await app.inject({ method: "GET", url: "/api/customers?q=a" });
    expect(anonymous.statusCode).toBe(401);
  });

  it("writes an edit audit with before and after and returns ticket history", async () => {
    const created = await createCustomer("own", {
      name: `Edit ${suffix}`,
      phonePrimary: `01310${suffix}`,
      customerType: "WALK_IN",
    });
    const id = (created.json() as CustomerBody).id;
    await db.customer.update({
      where: { id },
      data: { dueBalance: "10.50" },
    });
    const ticket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `T-${suffix}`,
        claimCode: `C-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        customerId: id,
        title: `Screen ${suffix}`,
        createdById: ownerId,
        dueTotal: "15.00",
      },
    });

    const updated = await app.inject({
      method: "PATCH",
      url: `/api/customers/${id}`,
      headers: asRole("desk"),
      payload: { name: `Edited ${suffix}` },
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json() as CustomerBody).name).toBe(`Edited ${suffix}`);

    const audit = await db.auditEvent.findFirst({
      where: { shopId, action: "CUSTOMER_UPDATED", entityId: id },
    });
    expect(audit?.beforeJson).toMatchObject({ name: `Edit ${suffix}` });
    expect(audit?.afterJson).toMatchObject({ name: `Edited ${suffix}` });

    const detail = await app.inject({
      method: "GET",
      url: `/api/customers/${id}`,
      headers: asRole("own"),
    });
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as CustomerDetail;
    expect(body.dueBalance).toBe("10.50");
    expect(body.tickets).toEqual([
      expect.objectContaining({
        id: ticket.id,
        ticketNo: `T-${suffix}`,
        title: `Screen ${suffix}`,
        status: "RECEIVED",
        dueTotal: "15.00",
      }),
    ]);
    expect(typeof body.tickets[0]?.receivedAt).toBe("string");

    const outsider = await db.customer.create({
      data: { shopId: otherShopId, name: `Hidden ${suffix}` },
    });
    const missing = await app.inject({
      method: "GET",
      url: `/api/customers/${outsider.id}`,
      headers: asRole("own"),
    });
    expect(missing.statusCode).toBe(404);
  });

  it("returns 403 when a technician creates or edits a customer", async () => {
    // Existing matrix: Technician has no customer.read or customer.write. Do not edit rbac.
    const created = await createCustomer("desk", {
      name: `Desk ${suffix}`,
      phonePrimary: `01110${suffix}`,
      customerType: "WALK_IN",
    });
    expect(created.statusCode).toBe(200);
    const id = (created.json() as CustomerBody).id;

    const deniedCreate = await createCustomer("tech", {
      name: `Tech ${suffix}`,
      phonePrimary: `01120${suffix}`,
      customerType: "WALK_IN",
    });
    expect(deniedCreate.statusCode).toBe(403);
    expect((deniedCreate.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    expect(
      await db.customer.count({ where: { shopId, phonePrimary: `01120${suffix}` } }),
    ).toBe(0);

    const deniedEdit = await app.inject({
      method: "PATCH",
      url: `/api/customers/${id}`,
      headers: asRole("tech"),
      payload: { name: `Tech edit ${suffix}` },
    });
    expect(deniedEdit.statusCode).toBe(403);
    expect((deniedEdit.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const unchanged = await db.customer.findUniqueOrThrow({ where: { id } });
    expect(unchanged.name).toBe(`Desk ${suffix}`);

    const deskEdit = await app.inject({
      method: "PATCH",
      url: `/api/customers/${id}`,
      headers: asRole("desk"),
      payload: { name: `Desk edit ${suffix}` },
    });
    expect(deskEdit.statusCode).toBe(200);
    expect((deskEdit.json() as CustomerBody).name).toBe(`Desk edit ${suffix}`);
  });

  it("merges customers, moves ticket and payment keys, and sums due balances", async () => {
    const keep = await createCustomer("own", {
      name: `Keep ${suffix}`,
      phonePrimary: `01210${suffix}`,
      customerType: "WALK_IN",
    });
    const drop = await createCustomer("own", {
      name: `Drop ${suffix}`,
      phonePrimary: `01220${suffix}`,
      customerType: "VENDOR",
    });
    const keepId = (keep.json() as CustomerBody).id;
    const dropId = (drop.json() as CustomerBody).id;
    await db.customer.update({ where: { id: keepId }, data: { dueBalance: "10.25" } });
    await db.customer.update({ where: { id: dropId }, data: { dueBalance: "2.50" } });
    const ticket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `M-${suffix}`,
        claimCode: `M-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        customerId: dropId,
        title: `Merge job ${suffix}`,
        createdById: ownerId,
        dueTotal: "2.50",
      },
    });
    const payment = await db.payment.create({
      data: {
        shopId,
        ticketId: ticket.id,
        customerId: dropId,
        method: "CASH",
        amount: "2.50",
        receivedById: ownerId,
      },
    });

    const deniedTech = await app.inject({
      method: "POST",
      url: "/api/customers/merge",
      headers: asRole("tech"),
      payload: { keepId, dropId },
    });
    expect(deniedTech.statusCode).toBe(403);
    expect((deniedTech.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const deniedDesk = await app.inject({
      method: "POST",
      url: "/api/customers/merge",
      headers: asRole("desk"),
      payload: { keepId, dropId },
    });
    expect(deniedDesk.statusCode).toBe(403);

    const merged = await app.inject({
      method: "POST",
      url: "/api/customers/merge",
      headers: asRole("own"),
      payload: { keepId, dropId },
    });
    expect(merged.statusCode).toBe(200);
    expect((merged.json() as CustomerBody).dueBalance).toBe("12.75");

    const keptTicket = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    const keptPayment = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(keptTicket.customerId).toBe(keepId);
    expect(keptPayment.customerId).toBe(keepId);

    const dropped = await db.customer.findUniqueOrThrow({ where: { id: dropId } });
    expect(dropped.deletedAt).toBeTruthy();
    expect(dropped.dueBalance.toFixed(2)).toBe("0.00");

    const audits = await db.auditEvent.findMany({
      where: { shopId, action: "CUSTOMER_MERGED", entityId: keepId },
    });
    expect(audits).toHaveLength(1);
    const deleteAudits = await db.auditEvent.findMany({
      where: { shopId, action: "CUSTOMER_DELETED", entityId: dropId },
    });
    expect(deleteAudits).toHaveLength(0);

    const listed = await app.inject({
      method: "GET",
      url: `/api/customers?q=${encodeURIComponent(`Drop ${suffix}`)}`,
      headers: asRole("own"),
    });
    expect((listed.json() as CustomerList).customers).toHaveLength(0);
  });

  it("exposes the customers nav item and no customer login UI", () => {
    const root = path.resolve(__dirname, "../../../frontend");
    const navPath = path.join(root, "src/features/customers/nav.ts");
    const pages = [
      "src/app/(app)/customers/page.tsx",
      "src/app/(app)/customers/new/page.tsx",
      "src/app/(app)/customers/[id]/page.tsx",
    ].map((file) => path.join(root, file));

    expect(fs.existsSync(navPath)).toBe(true);
    const nav = fs.readFileSync(navPath, "utf8");
    expect(nav).toContain('href: "/customers"');
    expect(nav).toContain('label: "Customers"');
    expect(nav).toContain('permission: "customer.read"');

    const source = pages.map((file) => fs.readFileSync(file, "utf8")).join("\n");
    expect(source).not.toMatch(/sign\s*up|signup|customer portal|customer login|\/portal/i);
    expect(fs.existsSync(path.join(root, "src/app/(app)/customers/login"))).toBe(false);
  });
});
