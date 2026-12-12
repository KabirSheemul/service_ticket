import type { Prisma } from "@prisma/client";

const DHAKA_TZ = "Asia/Dhaka";

export function dhakaCalendarDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DHAKA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function formatTicketNo(dayYmd: string, seq: number): string {
  const compact = dayYmd.replace(/-/g, "");
  return `ST-${compact}-${String(seq).padStart(4, "0")}`;
}

function formatClaimCode(seq: number): string {
  return `G-${String(seq).padStart(3, "0")}`;
}

export async function allocateTicketNumber(
  tx: Prisma.TransactionClient,
  shopId: string,
  now: Date,
): Promise<{ ticketNo: string; claimCode: string }> {
  const day = dhakaCalendarDay(now);
  await tx.$executeRaw`
    INSERT INTO ticket_daily_counters (shop_id, day, last_seq)
    VALUES (${shopId}::uuid, ${day}::date, 0)
    ON CONFLICT DO NOTHING`;
  const rows = await tx.$queryRaw<{ last_seq: number }[]>`
    SELECT last_seq
    FROM ticket_daily_counters
    WHERE shop_id = ${shopId}::uuid AND day = ${day}::date
    FOR UPDATE`;
  const current = rows[0]?.last_seq ?? 0;
  const next = current + 1;
  await tx.$executeRaw`
    UPDATE ticket_daily_counters
    SET last_seq = ${next}
    WHERE shop_id = ${shopId}::uuid AND day = ${day}::date`;
  return {
    ticketNo: formatTicketNo(day, next),
    claimCode: formatClaimCode(next),
  };
}