import type { TicketStatus } from "@prisma/client";

import { fail } from "../../lib/errors.js";

const ALLOWED: Record<TicketStatus, readonly TicketStatus[]> = {
  DRAFT: ["RECEIVED", "CANCELLED"],
  RECEIVED: ["DIAGNOSING", "IN_PROGRESS", "CANCELLED"],
  DIAGNOSING: ["WAITING_APPROVAL", "IN_PROGRESS", "WAITING_PARTS", "CANCELLED"],
  WAITING_APPROVAL: ["DIAGNOSING", "IN_PROGRESS", "CANCELLED"],
  WAITING_PARTS: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["WAITING_PARTS", "QC", "READY", "CANCELLED"],
  QC: ["IN_PROGRESS", "READY"],
  READY: ["DELIVERED", "UNCLAIMED", "IN_PROGRESS"],
  UNCLAIMED: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function assertTransition(from: TicketStatus, to: TicketStatus): void {
  const allowed = ALLOWED[from];
  if (!allowed.includes(to)) {
    fail("BAD_STATE", `Cannot move ticket from ${from} to ${to}`, 409);
  }
}

export function allowedTargets(
  from: TicketStatus,
  deliveryFrozen: boolean,
): TicketStatus[] {
  let targets = [...ALLOWED[from]];
  if (deliveryFrozen) {
    targets = targets.filter((status) => status !== "DELIVERED");
  }
  return targets;
}

export function assertTransitionWithFrozen(
  from: TicketStatus,
  to: TicketStatus,
  deliveryFrozen: boolean,
): void {
  if (from === "READY" && to === "DELIVERED" && deliveryFrozen) {
    fail("BAD_STATE", "Delivery is frozen for this ticket", 409);
  }
  assertTransition(from, to);
}