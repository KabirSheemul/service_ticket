"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

const BOARD_STATUSES = [
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_APPROVAL",
  "WAITING_PARTS",
  "IN_PROGRESS",
  "QC",
  "READY",
] as const;

type BoardTicket = {
  id: string;
  status: string;
};

function groupByStatus<T extends BoardTicket>(tickets: T[]) {
  const byStatus = new Map<string, T[]>();
  for (const ticket of tickets) {
    if (!BOARD_STATUSES.includes(ticket.status as (typeof BOARD_STATUSES)[number])) {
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

function cardDeviceLabel({
  modelName,
  title,
}: {
  modelName: string | null;
  title: string;
}): string {
  const model = modelName?.trim();
  return model ? model : title;
}

function rushBadgeVariant(priority: string): "destructive" | "secondary" {
  return priority === "RUSH" ? "destructive" : "secondary";
}

function statusMoveNote(to: string, cancelReason: string): string | null {
  if (to === "CANCELLED") {
    const trimmed = cancelReason.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return to;
}

type BoardTicketRow = {
  id: string;
  ticketNo: string;
  title: string;
  status: string;
  version: number;
  customerName: string;
  dueTotal: string;
  priority: string;
  modelName: string | null;
  nextStatuses: string[];
};

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function customerFirstName(customerName: string): string {
  const parts = customerName.trim().split(/\s+/);
  return parts[0] ?? customerName;
}

function BoardCard({
  ticket,
  onMoved,
}: {
  ticket: BoardTicketRow;
  onMoved: () => Promise<void>;
}) {
  const [cancelReason, setCancelReason] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  async function moveStatus(to: string) {
    const note = statusMoveNote(to, cancelReason);
    if (note === null) {
      return;
    }
    setMoving(to);
    setStatusError(null);
    try {
      await api(`/api/tickets/${ticket.id}/status`, {
        method: "POST",
        body: { to, version: ticket.version, note },
      } as unknown as Parameters<typeof api>[1]);
      setCancelReason("");
      await onMoved();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setStatusError(body?.error?.message ?? "Status change failed.");
    } finally {
      setMoving(null);
    }
  }

  const deviceLine = cardDeviceLabel({
    modelName: ticket.modelName,
    title: ticket.title,
  });

  return (
    <Card className="shadow-sm">
      <CardHeader className="gap-1 p-3 pb-0">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-sm font-medium">
            <Link
              href={`/tickets/${ticket.id}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              {ticket.ticketNo}
            </Link>
          </CardTitle>
          <Badge variant={rushBadgeVariant(ticket.priority)}>{ticket.priority}</Badge>
        </div>
        <CardDescription className="text-foreground text-sm font-medium">{deviceLine}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 p-3 pt-2 text-sm">
        <p className="text-muted-foreground line-clamp-2">{ticket.title}</p>
        <p>
          <span className="text-muted-foreground">Customer:</span> {customerFirstName(ticket.customerName)}
        </p>
        <p>
          <span className="text-muted-foreground">Due:</span> BDT {ticket.dueTotal}
        </p>
        {ticket.nextStatuses.includes("CANCELLED") ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`cancel-${ticket.id}`} className="text-xs">
              Cancel reason
            </Label>
            <Input
              id={`cancel-${ticket.id}`}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder="Required to cancel"
              className="h-8 text-sm"
            />
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          {ticket.nextStatuses.map((target) => {
            const note = statusMoveNote(target, cancelReason);
            const label = `Move to ${statusLabel(target)}`;
            return (
              <Button
                key={target}
                type="button"
                size="sm"
                variant={target === "CANCELLED" ? "destructive" : "secondary"}
                className="h-8 w-full justify-start text-xs"
                disabled={moving !== null || note === null}
                onClick={() => void moveStatus(target)}
              >
                {moving === target ? "…" : label}
              </Button>
            );
          })}
        </div>
        {statusError ? (
          <p className="text-destructive text-xs" role="alert">
            {statusError}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BoardView() {
  const [tickets, setTickets] = useState<BoardTicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ tickets: BoardTicketRow[] }>("/api/tickets");
      setTickets(data.tickets);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load tickets.");
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <p className="text-muted-foreground text-sm">Loading board…</p>;
  }

  if (error) {
    return (
      <p className="text-destructive text-sm" role="alert">
        {error}
      </p>
    );
  }

  const columns = groupByStatus(tickets);

  return (
    <div className="-mx-1 max-w-full overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3 px-1">
        {columns.map((column) => (
          <section
            key={column.status}
            className="flex w-[min(280px,85vw)] shrink-0 flex-col gap-2"
            aria-label={statusLabel(column.status)}
          >
            <header className="flex items-baseline justify-between gap-2 border-b pb-2">
              <h2 className="text-sm font-semibold">{statusLabel(column.status)}</h2>
              <span className="text-muted-foreground text-xs tabular-nums">{column.tickets.length}</span>
            </header>
            {column.tickets.length === 0 ? (
              <p className="text-muted-foreground py-2 text-xs">No tickets</p>
            ) : (
              column.tickets.map((ticket) => (
                <BoardCard key={ticket.id} ticket={ticket} onMoved={load} />
              ))
            )}
          </section>
        ))}
      </div>
    </div>
  );
}