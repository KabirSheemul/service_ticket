import type { Prisma } from "@prisma/client";

export type AuditEventInput = {
  shopId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ticketId?: string | null;
  customerId?: string | null;
  before?: Prisma.InputJsonValue | null;
  after?: Prisma.InputJsonValue | null;
  summary?: string | null;
};

function jsonOrUndefined(
  value: Prisma.InputJsonValue | null | undefined,
): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return value;
}

export async function writeAudit(
  tx: Prisma.TransactionClient,
  event: AuditEventInput,
): Promise<void> {
  await tx.auditEvent.create({
    data: {
      shopId: event.shopId,
      actorUserId: event.actorUserId ?? undefined,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId ?? undefined,
      ticketId: event.ticketId ?? undefined,
      customerId: event.customerId ?? undefined,
      beforeJson: jsonOrUndefined(event.before),
      afterJson: jsonOrUndefined(event.after),
      summary: event.summary ?? undefined,
    },
  });
}
