import type { AuditEvent, Prisma, User } from "@prisma/client";

import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { redactSecrets } from "./presenter.js";

const PAGE_SIZE = 50;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ListAuditFilters = {
  ticketId?: string;
  customerId?: string;
  actorUserId?: string;
  action?: string;
  from?: string;
  to?: string;
  cursor?: string;
  page?: number;
};

type AuditRow = AuditEvent & { actor: User | null };

function dhakaDayBounds(date: string): { start: Date; end: Date } {
  if (!DATE_RE.test(date)) {
    fail("VALIDATION", "Invalid date", 400);
  }
  const start = new Date(`${date}T00:00:00.000+06:00`);
  const end = new Date(`${date}T23:59:59.999+06:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    fail("VALIDATION", "Invalid date", 400);
  }
  return { start, end };
}

function mapListEvent(row: AuditRow) {
  return {
    id: row.id,
    action: row.action,
    ticketId: row.ticketId,
    customerId: row.customerId,
    actorUserId: row.actorUserId,
    actorName: row.actor?.fullName ?? null,
    summary: row.summary,
    createdAt: row.createdAt.toISOString(),
    before: redactSecrets(row.beforeJson ?? null),
    after: redactSecrets(row.afterJson ?? null),
  };
}

function sentenceForAudit(row: AuditEvent, actorName: string): string {
  switch (row.action) {
    case "TICKET_CREATED":
      return `${actorName} created this ticket`;
    case "TICKET_ASSIGNED":
      return `${actorName} assigned this ticket`;
    case "ITEM_ADDED":
      return `${actorName} added a charge`;
    case "ITEM_REMOVED":
      return `${actorName} removed a charge`;
    case "TICKET_DISCOUNT_CHANGED":
      return `${actorName} changed the discount`;
    default:
      if (row.summary) {
        return row.summary;
      }
      return `${actorName} recorded ${row.action}`;
  }
}

export async function listAudit(shopId: string, filters: ListAuditFilters) {
  const where: Prisma.AuditEventWhereInput = { shopId };

  if (filters.ticketId) where.ticketId = filters.ticketId;
  if (filters.customerId) where.customerId = filters.customerId;
  if (filters.actorUserId) where.actorUserId = filters.actorUserId;
  if (filters.action) where.action = filters.action;

  if (filters.from || filters.to) {
    const createdAt: Prisma.DateTimeFilter = {};
    if (filters.from) {
      createdAt.gte = dhakaDayBounds(filters.from).start;
    }
    if (filters.to) {
      createdAt.lte = dhakaDayBounds(filters.to).end;
    }
    where.createdAt = createdAt;
  }

  let skip = 0;
  if (filters.cursor) {
    const cursorRow = await db.auditEvent.findFirst({
      where: { id: filters.cursor, shopId },
    });
    if (!cursorRow) {
      fail("VALIDATION", "Unknown cursor", 400);
    }
    where.AND = [
      {
        OR: [
          { createdAt: { lt: cursorRow.createdAt } },
          { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
        ],
      },
    ];
  } else {
    const page = filters.page ?? 1;
    skip = (page - 1) * PAGE_SIZE;
  }

  const rows = await db.auditEvent.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE,
    skip: filters.cursor ? 0 : skip,
    include: { actor: true },
  });

  const events = rows.map(mapListEvent);
  const nextCursor =
    rows.length < PAGE_SIZE ? null : (rows[rows.length - 1]?.id ?? null);

  return { events, pageSize: PAGE_SIZE, nextCursor };
}

export async function timelineForTicket(shopId: string, ticketId: string) {
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, shopId },
    select: { id: true },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }

  const [auditRows, statusHistory] = await Promise.all([
    db.auditEvent.findMany({
      where: { shopId, ticketId },
      include: { actor: true },
    }),
    db.ticketStatusHistory.findMany({
      where: { ticketId },
      include: { changedBy: true },
    }),
  ]);

  type TimelineEntry = {
    id: string;
    at: Date;
    sentence: string;
    before: unknown;
    after: unknown;
  };

  const entries: TimelineEntry[] = [];

  for (const row of auditRows) {
    if (row.action === "TICKET_STATUS_CHANGED") {
      continue;
    }
    const actorName = row.actor?.fullName ?? "Someone";
    entries.push({
      id: row.id,
      at: row.createdAt,
      sentence: sentenceForAudit(row, actorName),
      before: redactSecrets(row.beforeJson ?? null),
      after: redactSecrets(row.afterJson ?? null),
    });
  }

  for (const change of statusHistory) {
    const actorName = change.changedBy.fullName ?? "Someone";
    const from = change.fromStatus ?? "none";
    entries.push({
      id: change.id,
      at: change.createdAt,
      sentence: `${actorName} changed status from ${from} to ${change.toStatus}`,
      before: null,
      after: null,
    });
  }

  entries.sort((a, b) => {
    const timeDiff = b.at.getTime() - a.at.getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  });

  return {
    events: entries.map((entry) => ({
      id: entry.id,
      at: entry.at.toISOString(),
      sentence: entry.sentence,
      before: entry.before,
      after: entry.after,
    })),
  };
}