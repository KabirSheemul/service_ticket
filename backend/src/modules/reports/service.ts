import { TicketStatus } from "@prisma/client";

import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, dec, round2 } from "../../lib/money.js";
import type { ReportQuery } from "./schemas.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

function dhakaRangeBounds(from: string, to: string): { start: Date; end: Date } {
  const { start } = dhakaDayBounds(from);
  const { end } = dhakaDayBounds(to);
  return { start, end };
}

function moneyString(value: Parameters<typeof dec>[0]): string {
  return round2(value).toFixed(2);
}

function escapeCsvField(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvRow(fields: string[]): string {
  return fields.map(escapeCsvField).join(",");
}

export type RevenueReport = {
  from: string;
  to: string;
  rows: { ticketType: string; netPayable: string }[];
  total: string;
};

export type WorkloadReport = {
  from: string;
  to: string;
  rows: {
    userId: string;
    fullName: string;
    assignedCount: number;
    deliveredCount: number;
  }[];
  assignedTotal: number;
  deliveredTotal: number;
};

export type PaymentsReport = {
  from: string;
  to: string;
  rows: { method: string; amount: string }[];
  total: string;
};

export async function revenueReport(
  shopId: string,
  query: ReportQuery,
): Promise<RevenueReport> {
  const { start, end } = dhakaRangeBounds(query.from, query.to);
  const grouped = await db.ticket.groupBy({
    by: ["ticketType"],
    where: {
      shopId,
      deletedAt: null,
      status: { not: TicketStatus.CANCELLED },
      receivedAt: { gte: start, lte: end },
    },
    _sum: { netPayable: true },
  });

  const rows = grouped
    .map((row) => ({
      ticketType: row.ticketType,
      netPayable: moneyString(row._sum.netPayable ?? 0),
    }))
    .sort((a, b) => a.ticketType.localeCompare(b.ticketType));

  const total = moneyString(
    rows.reduce((sum, row) => add(sum, row.netPayable), dec(0)),
  );

  return { from: query.from, to: query.to, rows, total };
}

export async function workloadReport(
  shopId: string,
  query: ReportQuery,
): Promise<WorkloadReport> {
  const { start, end } = dhakaRangeBounds(query.from, query.to);

  const assignedGroups = await db.ticket.groupBy({
    by: ["assignedToId"],
    where: {
      shopId,
      deletedAt: null,
      assignedToId: { not: null },
      receivedAt: { gte: start, lte: end },
    },
    _count: { _all: true },
  });

  const deliveredGroups = await db.ticket.groupBy({
    by: ["assignedToId"],
    where: {
      shopId,
      deletedAt: null,
      status: TicketStatus.DELIVERED,
      assignedToId: { not: null },
      deliveredAt: { gte: start, lte: end },
    },
    _count: { _all: true },
  });

  const assignedByUser = new Map<string, number>();
  for (const row of assignedGroups) {
    if (row.assignedToId) {
      assignedByUser.set(row.assignedToId, row._count._all);
    }
  }

  const deliveredByUser = new Map<string, number>();
  for (const row of deliveredGroups) {
    if (row.assignedToId) {
      deliveredByUser.set(row.assignedToId, row._count._all);
    }
  }

  const userIds = new Set([...assignedByUser.keys(), ...deliveredByUser.keys()]);
  const users =
    userIds.size > 0
      ? await db.user.findMany({
          where: { shopId, id: { in: [...userIds] } },
          select: { id: true, fullName: true },
        })
      : [];

  const nameById = new Map(users.map((user) => [user.id, user.fullName]));

  const rows = [...userIds]
    .map((userId) => ({
      userId,
      fullName: nameById.get(userId) ?? "Unknown",
      assignedCount: assignedByUser.get(userId) ?? 0,
      deliveredCount: deliveredByUser.get(userId) ?? 0,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const assignedTotal = rows.reduce((sum, row) => sum + row.assignedCount, 0);
  const deliveredTotal = rows.reduce((sum, row) => sum + row.deliveredCount, 0);

  return {
    from: query.from,
    to: query.to,
    rows,
    assignedTotal,
    deliveredTotal,
  };
}

export async function paymentsReport(
  shopId: string,
  query: ReportQuery,
): Promise<PaymentsReport> {
  const { start, end } = dhakaRangeBounds(query.from, query.to);
  const grouped = await db.payment.groupBy({
    by: ["method"],
    where: {
      shopId,
      voidedAt: null,
      receivedAt: { gte: start, lte: end },
    },
    _sum: { amount: true },
  });

  const rows = grouped
    .map((row) => ({
      method: row.method,
      amount: moneyString(row._sum.amount ?? 0),
    }))
    .sort((a, b) => a.method.localeCompare(b.method));

  const total = moneyString(
    rows.reduce((sum, row) => add(sum, row.amount), dec(0)),
  );

  return { from: query.from, to: query.to, rows, total };
}

export function revenueToCsv(report: RevenueReport): string {
  const lines = ["ticket_type,net_payable"];
  for (const row of report.rows) {
    lines.push(csvRow([row.ticketType, row.netPayable]));
  }
  return `${lines.join("\n")}\n`;
}

export function workloadToCsv(report: WorkloadReport): string {
  const lines = ["user_id,full_name,assigned_count,delivered_count"];
  for (const row of report.rows) {
    lines.push(
      csvRow([
        row.userId,
        row.fullName,
        String(row.assignedCount),
        String(row.deliveredCount),
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function paymentsToCsv(report: PaymentsReport): string {
  const lines = ["method,amount"];
  for (const row of report.rows) {
    lines.push(csvRow([row.method, row.amount]));
  }
  return `${lines.join("\n")}\n`;
}