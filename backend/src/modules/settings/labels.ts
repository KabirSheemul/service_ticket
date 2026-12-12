import { TicketStatus } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const TOKEN_COLOR = /^[a-z][a-z0-9-]{0,31}$/;

export type TagDto = { id: string; label: string; color: string };

export type StatusLabelDto = { status: string; displayName: string };

function parseColor(color: string): string {
  const trimmed = color.trim();
  if (HEX_COLOR.test(trimmed) || TOKEN_COLOR.test(trimmed)) {
    return trimmed;
  }
  fail("VALIDATION", "Invalid color", 400);
}

function parseLabel(label: string): string {
  const trimmed = label.trim();
  if (trimmed.length < 1 || trimmed.length > 64) {
    fail("VALIDATION", "Invalid label", 400);
  }
  return trimmed;
}

function parseDisplayName(displayName: string): string {
  const trimmed = displayName.trim();
  if (trimmed.length < 1 || trimmed.length > 64) {
    fail("VALIDATION", "Invalid display name", 400);
  }
  return trimmed;
}

function parseTicketStatus(status: string): TicketStatus {
  if (
    !Object.values(TicketStatus).includes(status as TicketStatus)
  ) {
    fail("VALIDATION", "Invalid status", 400);
  }
  return status as TicketStatus;
}

export async function listTags(
  shopId: string,
): Promise<{ tags: TagDto[] }> {
  const tags = await db.tagDefinition.findMany({
    where: { shopId },
    orderBy: { label: "asc" },
  });
  return {
    tags: tags.map((tag) => ({
      id: tag.id,
      label: tag.label,
      color: tag.color,
    })),
  };
}

export async function saveTag(
  actor: SessionPayload,
  input: { id?: string; label: string; color: string },
): Promise<TagDto> {
  const shopId = actor.shop.id;
  const label = parseLabel(input.label);
  const color = parseColor(input.color);

  if (input.id) {
    const existing = await db.tagDefinition.findFirst({
      where: { id: input.id, shopId },
    });
    if (!existing) {
      fail("NOT_FOUND", "Tag not found", 404);
    }

    const duplicate = await db.tagDefinition.findFirst({
      where: { shopId, label, NOT: { id: input.id } },
    });
    if (duplicate) {
      fail("CONFLICT", "A tag with this label already exists", 409);
    }

    return db.$transaction(async (tx) => {
      const updated = await tx.tagDefinition.update({
        where: { id: input.id },
        data: { label, color },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "SETTINGS_CHANGED",
        entityType: "tag_definition",
        entityId: updated.id,
        before: { label: existing.label, color: existing.color },
        after: { label: updated.label, color: updated.color },
      });
      return {
        id: updated.id,
        label: updated.label,
        color: updated.color,
      };
    });
  }

  const duplicate = await db.tagDefinition.findFirst({
    where: { shopId, label },
  });
  if (duplicate) {
    fail("CONFLICT", "A tag with this label already exists", 409);
  }

  return db.$transaction(async (tx) => {
    const created = await tx.tagDefinition.create({
      data: { shopId, label, color },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SETTINGS_CHANGED",
      entityType: "tag_definition",
      entityId: created.id,
      after: { label: created.label, color: created.color },
    });
    return {
      id: created.id,
      label: created.label,
      color: created.color,
    };
  });
}

export async function deleteTag(
  actor: SessionPayload,
  id: string,
): Promise<{ id: string }> {
  const shopId = actor.shop.id;
  const existing = await db.tagDefinition.findFirst({
    where: { id, shopId },
  });
  if (!existing) {
    fail("NOT_FOUND", "Tag not found", 404);
  }

  await db.$transaction(async (tx) => {
    await tx.tagDefinition.delete({ where: { id } });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SETTINGS_CHANGED",
      entityType: "tag_definition",
      entityId: id,
      before: { label: existing.label, color: existing.color },
    });
  });

  return { id };
}

export async function listStatusLabels(
  shopId: string,
): Promise<{ statuses: StatusLabelDto[] }> {
  const rows = await db.statusLabel.findMany({ where: { shopId } });
  const byStatus = new Map(
    rows.map((row) => [row.status, row.displayName] as const),
  );
  const statuses = Object.values(TicketStatus).map((status) => ({
    status,
    displayName: byStatus.get(status) ?? status,
  }));
  return { statuses };
}

export async function saveStatusLabel(
  actor: SessionPayload,
  statusInput: string,
  displayNameInput: string,
): Promise<StatusLabelDto> {
  const shopId = actor.shop.id;
  const status = parseTicketStatus(statusInput);
  const displayName = parseDisplayName(displayNameInput);

  return db.$transaction(async (tx) => {
    const before = await tx.statusLabel.findUnique({
      where: { shopId_status: { shopId, status } },
    });
    const saved = await tx.statusLabel.upsert({
      where: { shopId_status: { shopId, status } },
      create: { shopId, status, displayName },
      update: { displayName },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SETTINGS_CHANGED",
      entityType: "status_label",
      entityId: null,
      before: before
        ? { status: before.status, displayName: before.displayName }
        : { status, displayName: status },
      after: { status: saved.status, displayName: saved.displayName },
    });
    return { status: saved.status, displayName: saved.displayName };
  });
}