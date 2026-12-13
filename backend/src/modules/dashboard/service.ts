import type { Prisma, TicketStatus } from "@prisma/client";

import { db } from "../../lib/db.js";
import type { SessionPayload } from "../auth/schemas.js";
import { dhakaCalendarDay } from "../tickets/numbering.js";

const TERMINAL_STATUSES: TicketStatus[] = ["DELIVERED", "CANCELLED", "UNCLAIMED"];

export type DashboardCounts = {
  intakeToday: number;
  ready: number;
  deliveredToday: number;
  slaBreach: number;
  mine: { open: number; slaBreach: number };
};

function dhakaDayRange(now: Date): { start: Date; end: Date } {
  const day = dhakaCalendarDay(now);
  const start = new Date(`${day}T00:00:00.000+06:00`);
  const nextDay = dhakaCalendarDay(new Date(start.getTime() + 24 * 60 * 60 * 1000));
  const end = new Date(`${nextDay}T00:00:00.000+06:00`);
  return { start, end };
}

function activeShopWhere(shopId: string): Prisma.TicketWhereInput {
  return { shopId, deletedAt: null };
}

function slaBreachWhere(shopId: string, now: Date): Prisma.TicketWhereInput {
  return {
    ...activeShopWhere(shopId),
    status: { notIn: TERMINAL_STATUSES },
    promisedAt: { not: null, lt: now },
  };
}

function mineOpenWhere(shopId: string, userId: string): Prisma.TicketWhereInput {
  return {
    ...activeShopWhere(shopId),
    assignedToId: userId,
    status: { notIn: TERMINAL_STATUSES },
  };
}

export async function getDashboard(
  actor: SessionPayload,
  now: Date,
): Promise<DashboardCounts> {
  const shopId = actor.shop.id;
  const { start, end } = dhakaDayRange(now);

  const [
    intakeToday,
    ready,
    deliveredToday,
    slaBreach,
    mineOpen,
    mineSlaBreach,
  ] = await Promise.all([
    db.ticket.count({
      where: {
        ...activeShopWhere(shopId),
        receivedAt: { gte: start, lt: end },
      },
    }),
    db.ticket.count({
      where: {
        ...activeShopWhere(shopId),
        status: "READY",
      },
    }),
    db.ticket.count({
      where: {
        ...activeShopWhere(shopId),
        deliveredAt: { gte: start, lt: end },
      },
    }),
    db.ticket.count({ where: slaBreachWhere(shopId, now) }),
    db.ticket.count({ where: mineOpenWhere(shopId, actor.user.id) }),
    db.ticket.count({
      where: {
        ...slaBreachWhere(shopId, now),
        assignedToId: actor.user.id,
      },
    }),
  ]);

  return {
    intakeToday,
    ready,
    deliveredToday,
    slaBreach,
    mine: { open: mineOpen, slaBreach: mineSlaBreach },
  };
}