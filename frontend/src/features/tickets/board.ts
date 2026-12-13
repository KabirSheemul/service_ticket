export const BOARD_STATUSES = [
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_APPROVAL",
  "WAITING_PARTS",
  "IN_PROGRESS",
  "QC",
  "READY",
] as const;

export type BoardStatus = (typeof BOARD_STATUSES)[number];

export type BoardTicket = {
  id: string;
  status: string;
};

export type BoardColumn<T extends BoardTicket = BoardTicket> = {
  status: BoardStatus;
  tickets: T[];
};

export function groupByStatus<T extends BoardTicket>(tickets: T[]): BoardColumn<T>[] {
  const byStatus = new Map<string, T[]>();
  for (const ticket of tickets) {
    if (!BOARD_STATUSES.includes(ticket.status as BoardStatus)) {
      continue;
    }
    const list = byStatus.get(ticket.status) ?? [];
    list.push(ticket);
    byStatus.set(ticket.status, list);
  }
  return BOARD_STATUSES.map((status) => ({
    status,
    tickets: byStatus.get(status) ?? [],
  }));
}

export function cardDeviceLabel({
  modelName,
  title,
}: {
  modelName: string | null;
  title: string;
}): string {
  const model = modelName?.trim();
  return model ? model : title;
}

export function rushBadgeVariant(priority: string): "destructive" | "secondary" {
  return priority === "RUSH" ? "destructive" : "secondary";
}

export function statusMoveNote(to: string, cancelReason: string): string | null {
  if (to === "CANCELLED") {
    const trimmed = cancelReason.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return to;
}

export { BoardView } from "./board.jsx";

