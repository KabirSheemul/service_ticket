import type { Prisma } from "@prisma/client";

import { db } from "../../lib/db.js";
import { add, dec, round2 } from "../../lib/money.js";

const DHAKA_TZ = "Asia/Dhaka";

function dhakaCalendarDay(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DHAKA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function dhakaAgeDays(receivedAt: Date, now: Date): number {
  const startYmd = dhakaCalendarDay(receivedAt);
  const endYmd = dhakaCalendarDay(now);
  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  const start = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  return Math.round((end - start) / 86_400_000);
}

export function dueBucket(receivedAt: Date, now: Date): string {
  const age = dhakaAgeDays(receivedAt, now);
  if (age <= 7) return "0-7";
  if (age <= 30) return "8-30";
  if (age <= 60) return "31-60";
  return "60+";
}

export type DueRow = {
  id: string;
  name: string;
  phone: string | null;
  bucket: string;
  totalDue: string;
  ticketCount: number;
};

type CustomerAggregate = {
  id: string;
  name: string;
  phone: string | null;
  totalDue: Prisma.Decimal;
  oldestReceived: Date;
  ticketCount: number;
};

export async function listDues(
  shopId: string,
  now: Date,
): Promise<{ dues: DueRow[] }> {
  const tickets = await db.ticket.findMany({
    where: {
      shopId,
      deletedAt: null,
      status: { not: "CANCELLED" },
      dueTotal: { gt: 0 },
    },
    select: {
      dueTotal: true,
      receivedAt: true,
      customer: {
        select: {
          id: true,
          name: true,
          phonePrimary: true,
        },
      },
    },
  });

  const byCustomer = new Map<string, CustomerAggregate>();

  for (const ticket of tickets) {
    const { customer } = ticket;
    let row = byCustomer.get(customer.id);
    if (!row) {
      row = {
        id: customer.id,
        name: customer.name,
        phone: customer.phonePrimary,
        totalDue: dec(0),
        oldestReceived: ticket.receivedAt,
        ticketCount: 0,
      };
      byCustomer.set(customer.id, row);
    }
    row.totalDue = add(row.totalDue, ticket.dueTotal);
    row.ticketCount += 1;
    if (ticket.receivedAt < row.oldestReceived) {
      row.oldestReceived = ticket.receivedAt;
    }
  }

  const dues = [...byCustomer.values()]
    .map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone,
      bucket: dueBucket(row.oldestReceived, now),
      totalDue: round2(row.totalDue).toFixed(2),
      ticketCount: row.ticketCount,
    }))
    .sort((a, b) => {
      const dueCmp = dec(b.totalDue).cmp(dec(a.totalDue));
      if (dueCmp !== 0) return dueCmp;
      return a.name.localeCompare(b.name);
    });

  return { dues };
}