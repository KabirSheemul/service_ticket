import type {
  Prisma,
  Ticket,
  TicketPriority,
  TicketStatus,
  TicketType,
} from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { round2 } from "../../lib/money.js";
import { encryptSecret, decryptSecret } from "../../lib/secrets.js";
import { allocateTicketNumber } from "./numbering.js";
import type {
  CreateTicketBody,
  ListTicketsQuery,
  TransitionTicketBody,
  UpdateTicketBody,
} from "./schemas.js";
import {
  allowedTargets,
  assertTransitionWithFrozen,
} from "./transitions.js";

const DEVICE_TYPES: TicketType[] = [
  "SERVICE_HARDWARE",
  "SERVICE_SOFTWARE",
  "MIXED",
];

const OPEN_IMEI_STATUSES: TicketStatus[] = [
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_APPROVAL",
  "WAITING_PARTS",
  "IN_PROGRESS",
  "QC",
  "READY",
];

export type TicketDto = {
  id: string;
  ticketNo: string;
  claimCode: string;
  ticketType: TicketType;
  status: TicketStatus;
  title: string;
  priority: TicketPriority;
  version: number;
  customerName: string;
  phonePrimary: string | null;
  phoneAlt: string | null;
  brandName: string | null;
  modelName: string | null;
  tags: string[];
  assignedToId: string | null;
  assigneeName: string | null;
  promisedAt: string | null;
  dueTotal: string;
  hasPasscode: boolean;
  passcode?: string;
  warnings?: string[];
  nextStatuses: TicketStatus[];
  imei1?: string | null;
  softwareSubtype?: string | null;
  softwareTool?: string | null;
  softwareVersionNotes?: string | null;
  softwareOutcome?: string | null;
  softwareLegalAck?: boolean;
  estimateDecision?: string | null;
  estimateDecisionNote?: string | null;
  warrantyOfTicketId?: string | null;
  deliveryFrozen?: boolean;
  riskFlag?: string | null;
};

type TicketWithRelations = Ticket & {
  customer: { name: string; phonePrimary: string | null; phoneAlt: string | null };
  assignedTo: { fullName: string } | null;
  tags: { tag: string }[];
};

const ticketRowInclude = {
  customer: { select: { name: true, phonePrimary: true, phoneAlt: true } },
  assignedTo: { select: { fullName: true } },
  tags: { select: { tag: true } },
} as const;

function requiresDevice(type: TicketType): boolean {
  return DEVICE_TYPES.includes(type);
}

function isValidImei(imei: string): boolean {
  if (!/^\d{15}$/.test(imei)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let digit = Number.parseInt(imei[i] ?? "0", 10);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

function canViewPasscode(ticket: Ticket, viewer: SessionPayload): boolean {
  const role = viewer.user.role;
  if (role === "OWNER" || role === "MANAGER") return true;
  if (role === "TECHNICIAN" && ticket.assignedToId === viewer.user.id) return true;
  return false;
}

function auditTicketSnapshot(ticket: Ticket): Prisma.InputJsonObject {
  return {
    ticketNo: ticket.ticketNo,
    status: ticket.status,
    title: ticket.title,
    priority: ticket.priority,
    assignedToId: ticket.assignedToId,
    version: ticket.version,
    deliveryFrozen: ticket.deliveryFrozen,
    riskFlag: ticket.riskFlag,
  };
}

function toDto(
  ticket: TicketWithRelations,
  viewer: SessionPayload | null,
  warnings?: string[],
): TicketDto {
  const dto: TicketDto = {
    id: ticket.id,
    ticketNo: ticket.ticketNo,
    claimCode: ticket.claimCode,
    ticketType: ticket.ticketType,
    status: ticket.status,
    title: ticket.title,
    priority: ticket.priority,
    version: ticket.version,
    customerName: ticket.customer.name,
    phonePrimary: ticket.customer.phonePrimary,
    phoneAlt: ticket.customer.phoneAlt,
    brandName: ticket.brandName,
    modelName: ticket.modelName,
    tags: ticket.tags.map((row) => row.tag),
    assignedToId: ticket.assignedToId,
    assigneeName: ticket.assignedTo?.fullName ?? null,
    promisedAt: ticket.promisedAt?.toISOString() ?? null,
    dueTotal: round2(ticket.dueTotal).toFixed(2),
    hasPasscode: Boolean(ticket.devicePasscodeEnc),
    nextStatuses: allowedTargets(ticket.status, ticket.deliveryFrozen),
    imei1: ticket.imei1,
    softwareSubtype: ticket.softwareSubtype,
    softwareTool: ticket.softwareTool,
    softwareVersionNotes: ticket.softwareVersionNotes,
    softwareOutcome: ticket.softwareOutcome,
    softwareLegalAck: ticket.softwareLegalAck,
    estimateDecision: ticket.estimateDecision,
    estimateDecisionNote: ticket.estimateDecisionNote,
    warrantyOfTicketId: ticket.warrantyOfTicketId,
    deliveryFrozen: ticket.deliveryFrozen,
    riskFlag: ticket.riskFlag,
  };
  if (warnings && warnings.length > 0) dto.warnings = warnings;
  if (viewer && ticket.devicePasscodeEnc && canViewPasscode(ticket, viewer)) {
    dto.passcode = decryptSecret(ticket.devicePasscodeEnc);
  }
  return dto;
}

async function loadTicketRow(
  shopId: string,
  id: string,
): Promise<TicketWithRelations> {
  const ticket = await db.ticket.findFirst({
    where: { id, shopId, deletedAt: null },
    include: ticketRowInclude,
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
  return ticket;
}

async function assertCustomer(shopId: string, customerId: string): Promise<void> {
  const customer = await db.customer.findFirst({
    where: { id: customerId, shopId, deletedAt: null },
  });
  if (!customer) {
    fail("VALIDATION", "Customer not found in this shop", 400);
  }
}

async function assertBrandModel(
  shopId: string,
  brandId: string,
  modelId: string,
): Promise<{ brandName: string; modelName: string }> {
  const brand = await db.brand.findFirst({ where: { id: brandId, shopId } });
  if (!brand) fail("VALIDATION", "Brand not found", 400);
  const model = await db.deviceModel.findFirst({
    where: { id: modelId, shopId, brandId },
  });
  if (!model) fail("VALIDATION", "Model not found for brand", 400);
  return { brandName: brand.name, modelName: model.name };
}

async function assertAssignee(shopId: string, userId: string): Promise<void> {
  const user = await db.user.findFirst({
    where: { id: userId, shopId, deletedAt: null, isActive: true },
  });
  if (!user || user.role !== "TECHNICIAN") {
    fail("VALIDATION", "Assignee must be an active technician", 400);
  }
}

async function assertWarrantyTicket(
  shopId: string,
  warrantyOfTicketId: string,
): Promise<void> {
  const parent = await db.ticket.findFirst({
    where: { id: warrantyOfTicketId, shopId, deletedAt: null },
  });
  if (!parent) {
    fail("VALIDATION", "Warranty parent ticket not found", 400);
  }
}

type ImeiResult = { imei1: string | null; imei2: string | null; warnings: string[] };

async function resolveImeis(
  shopId: string,
  ticketType: TicketType,
  imei1Input: string | undefined | null,
  imei2Input: string | undefined | null,
  excludeTicketId?: string,
): Promise<ImeiResult> {
  const warnings: string[] = [];
  if (!requiresDevice(ticketType)) {
    return { imei1: null, imei2: null, warnings };
  }

  const settings = await db.shopSettings.findUnique({ where: { shopId } });
  const mode = settings?.imeiRequiredMode ?? "OFF";

  let imei1: string | null = null;
  let imei2: string | null = null;

  if (imei1Input !== undefined && imei1Input !== null && imei1Input.trim() !== "") {
    imei1 = imei1Input.trim();
  }
  if (imei2Input !== undefined && imei2Input !== null && imei2Input.trim() !== "") {
    imei2 = imei2Input.trim();
  }

  if (mode === "REQUIRED" && !imei1) {
    fail("VALIDATION", "IMEI is required for this shop", 400);
  }

  if (mode !== "OFF") {
    if (imei1 && !isValidImei(imei1)) {
      if (mode === "REQUIRED") {
        fail("VALIDATION", "IMEI is invalid", 400);
      }
      warnings.push("IMEI_INVALID");
    }
    if (imei2 && !isValidImei(imei2)) {
      if (mode === "REQUIRED") {
        fail("VALIDATION", "Secondary IMEI is invalid", 400);
      }
      warnings.push("IMEI_INVALID");
    }
  }

  if (imei1) {
    const open = await db.ticket.findFirst({
      where: {
        shopId,
        deletedAt: null,
        imei1,
        status: { in: OPEN_IMEI_STATUSES },
        ...(excludeTicketId ? { id: { not: excludeTicketId } } : {}),
      },
    });
    if (open) warnings.push("OPEN_IMEI_EXISTS");
  }

  return { imei1, imei2, warnings };
}

function defaultPromisedAt(hours: number): Date {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

export async function createTicket(
  actor: SessionPayload,
  input: CreateTicketBody,
): Promise<TicketDto> {
  const shopId = actor.shop.id;
  await assertCustomer(shopId, input.customerId);

  let brandId: string | null = null;
  let modelId: string | null = null;
  let brandName: string | null = null;
  let modelName: string | null = null;

  if (requiresDevice(input.ticketType)) {
    if (!input.brandId || !input.modelId) {
      fail("VALIDATION", "Brand and model are required", 400);
    }
    const names = await assertBrandModel(shopId, input.brandId, input.modelId);
    brandId = input.brandId;
    modelId = input.modelId;
    brandName = names.brandName;
    modelName = names.modelName;
  }

  if (input.assignedToId) {
    await assertAssignee(shopId, input.assignedToId);
  }

  if (input.warrantyOfTicketId) {
    await assertWarrantyTicket(shopId, input.warrantyOfTicketId);
  }

  const imeis = await resolveImeis(
    shopId,
    input.ticketType,
    input.imei1,
    input.imei2,
  );

  const settings = await db.shopSettings.findUnique({ where: { shopId } });
  const promiseHours = settings?.defaultPromiseHours ?? 24;
  const promisedAt = input.promisedAt
    ? new Date(input.promisedAt)
    : defaultPromisedAt(promiseHours);

  const passcodeEnc =
    input.passcode && input.passcode.length > 0
      ? encryptSecret(input.passcode)
      : null;

  const now = new Date();

  const created = await db.$transaction(async (tx) => {
    const { ticketNo, claimCode } = await allocateTicketNumber(tx, shopId, now);
    const ticket = await tx.ticket.create({
      data: {
        shopId,
        ticketNo,
        claimCode,
        ticketType: input.ticketType,
        customerId: input.customerId,
        title: input.title,
        brandId,
        modelId,
        brandName,
        modelName,
        imei1: imeis.imei1,
        imei2: imeis.imei2,
        promisedAt,
        assignedToId: input.assignedToId ?? null,
        createdById: actor.user.id,
        warrantyOfTicketId: input.warrantyOfTicketId ?? null,
        accessoriesJson: (input.accessoriesJson ?? {}) as Prisma.InputJsonValue,
        conditionNotes: input.conditionNotes ?? null,
        devicePasscodeEnc: passcodeEnc,
        description: input.description ?? null,
        softwareSubtype: input.softwareSubtype ?? null,
        softwareTool: input.softwareTool ?? null,
        softwareVersionNotes: input.softwareVersionNotes ?? null,
        softwareOutcome: input.softwareOutcome ?? null,
        softwareLegalAck: input.softwareLegalAck ?? false,
      },
      include: ticketRowInclude,
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "TICKET_CREATED",
      entityType: "ticket",
      entityId: ticket.id,
      ticketId: ticket.id,
      customerId: ticket.customerId,
      after: auditTicketSnapshot(ticket),
    });

    if (input.assignedToId) {
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "TICKET_ASSIGNED",
        entityType: "ticket",
        entityId: ticket.id,
        ticketId: ticket.id,
        after: { assignedToId: input.assignedToId },
      });
    }

    return ticket;
  });

  return toDto(created, actor, imeis.warnings);
}

async function commitTicketVersion(
  tx: Prisma.TransactionClient,
  shopId: string,
  id: string,
  version: number,
  data: Prisma.TicketUncheckedUpdateManyInput,
): Promise<void> {
  const { count } = await tx.ticket.updateMany({
    where: { id, shopId, version, deletedAt: null },
    data: { ...data, version: { increment: 1 } },
  });
  if (count !== 1) {
    fail("CONFLICT", "Ticket was modified by someone else", 409);
  }
}

async function loadTicketRowInTx(
  tx: Prisma.TransactionClient,
  shopId: string,
  id: string,
): Promise<TicketWithRelations> {
  const ticket = await tx.ticket.findFirst({
    where: { id, shopId, deletedAt: null },
    include: ticketRowInclude,
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
  return ticket;
}

export async function updateTicket(
  actor: SessionPayload,
  id: string,
  input: UpdateTicketBody,
): Promise<TicketDto> {
  const shopId = actor.shop.id;
  const existing = await loadTicketRow(shopId, id);

  const warnings: string[] = [];
  const data: Prisma.TicketUncheckedUpdateManyInput = {};

  if (input.title !== undefined) data.title = input.title;
  if (input.priority !== undefined) data.priority = input.priority;

  if (input.assignedToId !== undefined) {
    if (input.assignedToId) await assertAssignee(shopId, input.assignedToId);
    data.assignedToId = input.assignedToId;
  }

  if (input.deliveryFrozen !== undefined) data.deliveryFrozen = input.deliveryFrozen;
  if (input.riskFlag !== undefined) data.riskFlag = input.riskFlag;

  if (input.promisedAt !== undefined) {
    data.promisedAt = input.promisedAt ? new Date(input.promisedAt) : null;
  }

  if (input.accessoriesJson !== undefined) {
    data.accessoriesJson = input.accessoriesJson as Prisma.InputJsonValue;
  }
  if (input.conditionNotes !== undefined) data.conditionNotes = input.conditionNotes;
  if (input.description !== undefined) data.description = input.description;

  if (input.softwareSubtype !== undefined) data.softwareSubtype = input.softwareSubtype;
  if (input.softwareTool !== undefined) data.softwareTool = input.softwareTool;
  if (input.softwareVersionNotes !== undefined) {
    data.softwareVersionNotes = input.softwareVersionNotes;
  }
  if (input.softwareOutcome !== undefined) data.softwareOutcome = input.softwareOutcome;
  if (input.softwareLegalAck !== undefined) {
    data.softwareLegalAck = input.softwareLegalAck;
  }
  if (input.estimateDecision !== undefined) {
    data.estimateDecision = input.estimateDecision;
    if (input.estimateDecision !== null) {
      data.estimateDecidedAt = new Date();
    }
  }
  if (input.estimateDecisionNote !== undefined) {
    data.estimateDecisionNote = input.estimateDecisionNote;
  }

  if (input.brandId !== undefined || input.modelId !== undefined) {
    if (!requiresDevice(existing.ticketType)) {
      fail("VALIDATION", "This ticket type does not use brand or model", 400);
    }
    const brandId = input.brandId ?? existing.brandId;
    const modelId = input.modelId ?? existing.modelId;
    if (!brandId || !modelId) {
      fail("VALIDATION", "Brand and model are required", 400);
    }
    const names = await assertBrandModel(shopId, brandId, modelId);
    data.brandId = brandId;
    data.modelId = modelId;
    data.brandName = names.brandName;
    data.modelName = names.modelName;
  }

  if (input.imei1 !== undefined || input.imei2 !== undefined) {
    const imeis = await resolveImeis(
      shopId,
      existing.ticketType,
      input.imei1 ?? existing.imei1,
      input.imei2 ?? existing.imei2,
      id,
    );
    data.imei1 = imeis.imei1;
    data.imei2 = imeis.imei2;
    warnings.push(...imeis.warnings);
  }

  if (input.passcode !== undefined) {
    data.devicePasscodeEnc =
      input.passcode && input.passcode.length > 0
        ? encryptSecret(input.passcode)
        : null;
  }

  const assigneeChanging =
    input.assignedToId !== undefined &&
    input.assignedToId !== existing.assignedToId;

  const updated = await db.$transaction(async (tx) => {
    await commitTicketVersion(tx, shopId, id, input.version, data);
    const ticket = await loadTicketRowInTx(tx, shopId, id);

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "TICKET_UPDATED",
      entityType: "ticket",
      entityId: ticket.id,
      ticketId: ticket.id,
      before: auditTicketSnapshot(existing),
      after: auditTicketSnapshot(ticket),
    });

    if (assigneeChanging) {
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "TICKET_ASSIGNED",
        entityType: "ticket",
        entityId: ticket.id,
        ticketId: ticket.id,
        before: { assignedToId: existing.assignedToId },
        after: { assignedToId: ticket.assignedToId },
      });
    }

    return ticket;
  });

  return toDto(updated, actor, warnings);
}

export async function transitionTicket(
  actor: SessionPayload,
  id: string,
  input: TransitionTicketBody,
): Promise<TicketDto> {
  const shopId = actor.shop.id;
  const existing = await loadTicketRow(shopId, id);

  if (input.to === "CANCELLED") {
    if (!input.note || input.note.trim() === "") {
      fail("VALIDATION", "Cancel reason is required", 400);
    }
  }

  assertTransitionWithFrozen(existing.status, input.to, existing.deliveryFrozen);

  const now = new Date();
  const data: Prisma.TicketUncheckedUpdateManyInput = {
    status: input.to,
  };

  if (input.to === "CANCELLED") {
    data.cancelledAt = now;
    data.cancelReason = input.note!.trim();
  }
  if (input.to === "READY") data.readyAt = now;
  if (input.to === "DELIVERED") data.deliveredAt = now;

  const updated = await db.$transaction(async (tx) => {
    await commitTicketVersion(tx, shopId, id, input.version, data);
    const ticket = await loadTicketRowInTx(tx, shopId, id);

    await tx.ticketStatusHistory.create({
      data: {
        ticketId: id,
        fromStatus: existing.status,
        toStatus: input.to,
        note: input.note ?? null,
        changedById: actor.user.id,
      },
    });

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "TICKET_STATUS_CHANGED",
      entityType: "ticket",
      entityId: ticket.id,
      ticketId: ticket.id,
      before: { status: existing.status },
      after: { status: input.to },
      summary: input.note ?? undefined,
    });

    return ticket;
  });

  return toDto(updated, actor);
}

export async function getTicket(
  shopId: string,
  id: string,
  viewer: SessionPayload | null = null,
): Promise<TicketDto> {
  const ticket = await loadTicketRow(shopId, id);
  return toDto(ticket, viewer);
}

export async function listTickets(
  shopId: string,
  filters: ListTicketsQuery,
  viewer: SessionPayload | null = null,
): Promise<{ tickets: TicketDto[] }> {
  const q = filters.q?.trim() ?? "";
  const where: Prisma.TicketWhereInput = {
    shopId,
    deletedAt: null,
  };

  if (filters.status) where.status = filters.status;
  if (filters.ticketType) where.ticketType = filters.ticketType;
  if (filters.assignedToId) where.assignedToId = filters.assignedToId;
  if (filters.tag) {
    where.tags = { some: { tag: filters.tag } };
  }
  if (q) {
    where.OR = [
      { ticketNo: { contains: q, mode: "insensitive" } },
      { imei1: { contains: q } },
      {
        customer: {
          OR: [
            { phonePrimary: { contains: q } },
            { phoneAlt: { contains: q } },
          ],
        },
      },
    ];
  }

  const tickets = await db.ticket.findMany({
    where,
    orderBy: { receivedAt: "desc" },
    include: {
      customer: { select: { name: true, phonePrimary: true, phoneAlt: true } },
      assignedTo: { select: { fullName: true } },
      tags: { select: { tag: true } },
    },
  });

  return {
    tickets: tickets.map((ticket) => toDto(ticket, viewer)),
  };
}