import type { Customer, Prisma } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, round2 } from "../../lib/money.js";
import type {
  CreateCustomerBody,
  MergeCustomersBody,
  UpdateCustomerBody,
} from "./schemas.js";

export type CustomerDto = {
  id: string;
  name: string;
  phonePrimary: string | null;
  phoneAlt: string | null;
  customerType: "WALK_IN" | "VENDOR" | "CORPORATE";
  notes?: string | null;
  dueBalance: string;
  warning?: string;
  tickets?: {
    id: string;
    ticketNo: string;
    title: string;
    status: string;
    dueTotal: string;
    receivedAt: string;
  }[];
};

function normalizePhone(value: string | undefined): string | null {
  if (value === undefined || value.trim() === "") return null;
  return value.trim();
}

function moneyString(value: Prisma.Decimal): string {
  return round2(value).toFixed(2);
}

function auditSnapshot(customer: Customer): Prisma.InputJsonObject {
  return {
    name: customer.name,
    phonePrimary: customer.phonePrimary,
    phoneAlt: customer.phoneAlt,
    customerType: customer.customerType,
    notes: customer.notes,
  };
}

function toDto(customer: Customer, warning?: string): CustomerDto {
  const dto: CustomerDto = {
    id: customer.id,
    name: customer.name,
    phonePrimary: customer.phonePrimary,
    phoneAlt: customer.phoneAlt,
    customerType: customer.customerType,
    dueBalance: moneyString(customer.dueBalance),
  };
  if (warning) dto.warning = warning;
  return dto;
}

async function allowWalkinWithoutPhone(shopId: string): Promise<boolean> {
  const settings = await db.shopSettings.findUnique({ where: { shopId } });
  return settings?.allowWalkinWithoutPhone ?? true;
}

async function findDuplicatePhone(
  shopId: string,
  phonePrimary: string | null,
  excludeId?: string,
): Promise<Customer | null> {
  if (!phonePrimary) return null;
  return db.customer.findFirst({
    where: {
      shopId,
      phonePrimary,
      deletedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
}

function assertPhoneAllowed(
  phonePrimary: string | null,
  walkinWithoutPhone: boolean,
): void {
  if (!walkinWithoutPhone && !phonePrimary) {
    fail("VALIDATION", "Primary phone is required", 400);
  }
}

export async function searchCustomers(
  shopId: string,
  q: string,
): Promise<{ customers: CustomerDto[] }> {
  const query = q.trim();
  const where: Prisma.CustomerWhereInput = {
    shopId,
    deletedAt: null,
  };

  if (query !== "") {
    where.OR = [
      { name: { contains: query, mode: "insensitive" } },
      { phonePrimary: { startsWith: query } },
      { phoneAlt: { startsWith: query } },
    ];
  }

  const rows = await db.customer.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return { customers: rows.map((row) => toDto(row)) };
}

export async function createCustomer(
  actor: SessionPayload,
  input: CreateCustomerBody,
): Promise<CustomerDto> {
  const shopId = actor.shop.id;
  const phonePrimary = normalizePhone(input.phonePrimary);
  const phoneAlt = normalizePhone(input.phoneAlt);
  const walkinOk = await allowWalkinWithoutPhone(shopId);
  assertPhoneAllowed(phonePrimary, walkinOk);

  const duplicate = await findDuplicatePhone(shopId, phonePrimary);
  if (duplicate && input.rejectDuplicatePhone) {
    fail("CONFLICT", "A customer with this phone already exists", 409);
  }

  const warning = duplicate ? "PHONE_EXISTS" : undefined;

  const customer = await db.$transaction(async (tx) => {
    const created = await tx.customer.create({
      data: {
        shopId,
        name: input.name.trim(),
        phonePrimary,
        phoneAlt,
        customerType: input.customerType,
        notes: input.notes?.trim() || null,
        address: input.address?.trim() || null,
        createdById: actor.user.id,
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "CUSTOMER_CREATED",
      entityType: "customer",
      entityId: created.id,
      customerId: created.id,
      after: auditSnapshot(created),
    });
    return created;
  });

  return toDto(customer, warning);
}

export async function updateCustomer(
  actor: SessionPayload,
  id: string,
  input: UpdateCustomerBody,
): Promise<CustomerDto> {
  const shopId = actor.shop.id;
  const existing = await db.customer.findFirst({
    where: { id, shopId, deletedAt: null },
  });
  if (!existing) {
    fail("NOT_FOUND", "Customer not found", 404);
  }

  const phonePrimary =
    input.phonePrimary !== undefined
      ? normalizePhone(input.phonePrimary)
      : existing.phonePrimary;
  const phoneAlt =
    input.phoneAlt !== undefined ? normalizePhone(input.phoneAlt) : existing.phoneAlt;

  if (input.phonePrimary !== undefined) {
    const walkinOk = await allowWalkinWithoutPhone(shopId);
    assertPhoneAllowed(phonePrimary, walkinOk);
  }

  const duplicate = await findDuplicatePhone(shopId, phonePrimary, id);
  if (duplicate && input.rejectDuplicatePhone) {
    fail("CONFLICT", "A customer with this phone already exists", 409);
  }
  const warning = duplicate ? "PHONE_EXISTS" : undefined;

  const customer = await db.$transaction(async (tx) => {
    const updated = await tx.customer.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.phonePrimary !== undefined ? { phonePrimary } : {}),
        ...(input.phoneAlt !== undefined ? { phoneAlt } : {}),
        ...(input.customerType !== undefined
          ? { customerType: input.customerType }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "CUSTOMER_UPDATED",
      entityType: "customer",
      entityId: id,
      customerId: id,
      before: auditSnapshot(existing),
      after: auditSnapshot(updated),
    });
    return updated;
  });

  return toDto(customer, warning);
}

export async function getCustomer(shopId: string, id: string): Promise<CustomerDto> {
  const customer = await db.customer.findFirst({
    where: { id, shopId, deletedAt: null },
    include: {
      tickets: {
        where: { deletedAt: null },
        orderBy: { receivedAt: "desc" },
        take: 20,
        select: {
          id: true,
          ticketNo: true,
          title: true,
          status: true,
          dueTotal: true,
          receivedAt: true,
        },
      },
    },
  });
  if (!customer) {
    fail("NOT_FOUND", "Customer not found", 404);
  }

  const { tickets, ...rest } = customer;
  const dto = toDto(rest);
  dto.notes = rest.notes;
  dto.tickets = tickets.map((ticket) => ({
    id: ticket.id,
    ticketNo: ticket.ticketNo,
    title: ticket.title,
    status: ticket.status,
    dueTotal: moneyString(ticket.dueTotal),
    receivedAt: ticket.receivedAt.toISOString(),
  }));
  return dto;
}

export async function softDeleteCustomer(
  actor: SessionPayload,
  id: string,
): Promise<CustomerDto> {
  const shopId = actor.shop.id;
  const existing = await db.customer.findFirst({
    where: { id, shopId, deletedAt: null },
  });
  if (!existing) {
    fail("NOT_FOUND", "Customer not found", 404);
  }

  const customer = await db.$transaction(async (tx) => {
    const deleted = await tx.customer.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "CUSTOMER_DELETED",
      entityType: "customer",
      entityId: id,
      customerId: id,
      before: auditSnapshot(existing),
      after: auditSnapshot(deleted),
    });
    return deleted;
  });

  return toDto(customer);
}

export async function mergeCustomers(
  actor: SessionPayload,
  input: MergeCustomersBody,
): Promise<CustomerDto> {
  const shopId = actor.shop.id;
  const { keepId, dropId } = input;
  if (keepId === dropId) {
    fail("VALIDATION", "Cannot merge a customer with itself", 400);
  }

  const customer = await db.$transaction(async (tx) => {
    const keep = await tx.customer.findFirst({
      where: { id: keepId, shopId, deletedAt: null },
    });
    const drop = await tx.customer.findFirst({
      where: { id: dropId, shopId, deletedAt: null },
    });
    if (!keep || !drop) {
      fail("NOT_FOUND", "Customer not found", 404);
    }

    await tx.ticket.updateMany({
      where: { shopId, customerId: dropId },
      data: { customerId: keepId },
    });
    await tx.payment.updateMany({
      where: { shopId, customerId: dropId },
      data: { customerId: keepId },
    });

    const mergedDue = round2(add(keep.dueBalance, drop.dueBalance));
    const updatedKeep = await tx.customer.update({
      where: { id: keepId },
      data: { dueBalance: mergedDue },
    });
    const updatedDrop = await tx.customer.update({
      where: { id: dropId },
      data: { dueBalance: round2(0), deletedAt: new Date() },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "CUSTOMER_MERGED",
      entityType: "customer",
      entityId: keepId,
      customerId: keepId,
      before: {
        keep: auditSnapshot(keep),
        drop: auditSnapshot(drop),
      },
      after: {
        keep: auditSnapshot(updatedKeep),
        drop: auditSnapshot(updatedDrop),
      },
    });

    return updatedKeep;
  });

  return toDto(customer);
}