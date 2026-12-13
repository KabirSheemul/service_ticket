import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { can, type Role } from "../../lib/rbac.js";
import { listTags } from "../settings/labels.js";

const ROLES: Role[] = ["OWNER", "MANAGER", "FRONT_DESK", "TECHNICIAN"];
const MAX_TAGS = 10;
const MAX_TAG_LEN = 24;

export type CommentDto = {
  id: string;
  body: string;
  isInternal: boolean;
};

export function assertTicketUpdate(role: string): void {
  if (!ROLES.includes(role as Role) || !can(role as Role, "ticket.update")) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }
}

async function assertTicket(shopId: string, ticketId: string): Promise<void> {
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, shopId, deletedAt: null },
    select: { id: true },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

function parseTags(input: string[]): string[] {
  const normalized = input.map((tag) => normalizeTag(tag));
  const unique: string[] = [];
  for (const tag of normalized) {
    if (tag === "") {
      fail("VALIDATION", "Invalid tag", 400);
    }
    if (tag.length > MAX_TAG_LEN) {
      fail("VALIDATION", "Tag is too long", 400);
    }
    if (!unique.includes(tag)) {
      unique.push(tag);
    }
  }
  if (unique.length > MAX_TAGS) {
    fail("VALIDATION", "Too many tags", 400);
  }
  return unique;
}

export async function listComments(
  shopId: string,
  ticketId: string,
): Promise<{ comments: CommentDto[] }> {
  await assertTicket(shopId, ticketId);
  const rows = await db.ticketComment.findMany({
    where: { ticketId },
    orderBy: { createdAt: "asc" },
  });
  return {
    comments: rows.map((row) => ({
      id: row.id,
      body: row.body,
      isInternal: row.isInternal,
    })),
  };
}

export async function addComment(
  actor: SessionPayload,
  ticketId: string,
  body: string,
  isInternal = true,
): Promise<CommentDto> {
  await assertTicket(actor.shop.id, ticketId);
  const trimmed = body.trim();
  if (trimmed === "") {
    fail("VALIDATION", "Comment body is required", 400);
  }

  const row = await db.$transaction(async (tx) => {
    const comment = await tx.ticketComment.create({
      data: {
        ticketId,
        authorId: actor.user.id,
        body: trimmed,
        isInternal,
      },
    });

    await writeAudit(tx, {
      shopId: actor.shop.id,
      actorUserId: actor.user.id,
      action: "TICKET_COMMENTED",
      entityType: "ticket_comment",
      entityId: comment.id,
      ticketId,
      after: { body: trimmed, isInternal },
    });

    return comment;
  });

  return {
    id: row.id,
    body: row.body,
    isInternal: row.isInternal,
  };
}

export async function listTicketTags(
  shopId: string,
  ticketId: string,
): Promise<{ tags: string[] }> {
  await assertTicket(shopId, ticketId);
  const rows = await db.ticketTag.findMany({
    where: { ticketId },
    orderBy: { tag: "asc" },
  });
  return { tags: rows.map((row) => row.tag) };
}

export async function listTagSuggestions(
  shopId: string,
): Promise<{ suggestions: { id: string; label: string; color: string }[] }> {
  const { tags } = await listTags(shopId);
  return { suggestions: tags };
}

export async function replaceTags(
  actor: SessionPayload,
  ticketId: string,
  tagsInput: string[],
): Promise<{ tags: string[] }> {
  const shopId = actor.shop.id;
  await assertTicket(shopId, ticketId);
  const tags = parseTags(tagsInput);

  const existing = await db.ticketTag.findMany({
    where: { ticketId },
    orderBy: { tag: "asc" },
  });
  const before = existing.map((row) => row.tag);

  await db.$transaction(async (tx) => {
    await tx.ticketTag.deleteMany({
      where: {
        ticketId,
        tag: { notIn: tags },
      },
    });

    if (tags.length > 0) {
      await tx.ticketTag.createMany({
        data: tags.map((tag) => ({ ticketId, tag })),
        skipDuplicates: true,
      });
    }

    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "TICKET_TAGS_CHANGED",
      entityType: "ticket",
      entityId: ticketId,
      ticketId,
      before: { tags: before },
      after: { tags },
    });
  });

  return { tags };
}