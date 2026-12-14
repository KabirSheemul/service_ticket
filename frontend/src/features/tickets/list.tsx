"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { api, type ApiErrorBody } from "../../lib/api";

export type TicketListFilters = {
  q: string;
  status: string;
  ticketType: string;
  assignedToId: string;
  tag: string;
};

export function toTicketQuery(filters: TicketListFilters): string {
  const params = new URLSearchParams();
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.status) params.set("status", filters.status);
  if (filters.ticketType) params.set("ticketType", filters.ticketType);
  if (filters.assignedToId) params.set("assignedToId", filters.assignedToId);
  if (filters.tag) params.set("tag", filters.tag);
  const query = params.toString();
  return query ? `/api/tickets?${query}` : "/api/tickets";
}

type TicketListItem = {
  id: string;
  ticketNo: string;
  claimCode: string;
  ticketType: string;
  status: string;
  customerName: string;
  phonePrimary: string | null;
  phoneAlt: string | null;
  brandName: string | null;
  modelName: string | null;
  assignedToId: string | null;
  assigneeName: string | null;
  promisedAt: string | null;
  dueTotal: string;
  tags: string[];
};

const TICKET_TYPES = [
  "SERVICE_HARDWARE",
  "SERVICE_SOFTWARE",
  "SALE_SOFTWARE",
  "SALE_PRODUCT",
  "MIXED",
] as const;

const STATUSES = [
  "DRAFT",
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_APPROVAL",
  "WAITING_PARTS",
  "IN_PROGRESS",
  "QC",
  "READY",
  "DELIVERED",
  "CANCELLED",
  "UNCLAIMED",
] as const;

const emptyFilters: TicketListFilters = {
  q: "",
  status: "",
  ticketType: "",
  assignedToId: "",
  tag: "",
};

function formatPhone(ticket: TicketListItem): string {
  return ticket.phonePrimary ?? ticket.phoneAlt ?? "—";
}

function formatDevice(ticket: TicketListItem): string {
  const parts = [ticket.brandName, ticket.modelName].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "—";
}

function formatPromise(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function ListView() {
  const [filters, setFilters] = useState<TicketListFilters>(emptyFilters);
  const [searchDraft, setSearchDraft] = useState("");
  const [tickets, setTickets] = useState<TicketListItem[]>([]);
  const [optionTickets, setOptionTickets] = useState<TicketListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await api<{ tickets: TicketListItem[] }>("/api/tickets");
        if (!cancelled) setOptionTickets(data.tickets);
      } catch {
        if (!cancelled) setOptionTickets([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ tickets: TicketListItem[] }>(toTicketQuery(filters));
      setTickets(data.tickets);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load tickets.");
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const technicians = useMemo(() => {
    const byId = new Map<string, string>();
    for (const ticket of optionTickets) {
      if (ticket.assignedToId && ticket.assigneeName) {
        byId.set(ticket.assignedToId, ticket.assigneeName);
      }
    }
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [optionTickets]);

  const tagOptions = useMemo(() => {
    const tags = new Set<string>();
    for (const ticket of optionTickets) {
      for (const tag of ticket.tags ?? []) tags.add(tag);
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
  }, [optionTickets]);

  function onSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters((current) => ({ ...current, q: searchDraft }));
  }

  function clearFilters() {
    setSearchDraft("");
    setFilters(emptyFilters);
  }

  const hasActiveFilters =
    filters.q.trim() !== "" ||
    filters.status !== "" ||
    filters.ticketType !== "" ||
    filters.assignedToId !== "" ||
    filters.tag !== "";

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-4">
      <form
        className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-end"
        onSubmit={onSearchSubmit}
      >
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="ticket-search">Search</Label>
          <Input
            id="ticket-search"
            name="q"
            placeholder="Ticket number, phone, or IMEI"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
          />
        </div>
        <Button type="submit" size="sm">
          Search
        </Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1.5">
          <Label htmlFor="filter-type">Type</Label>
          <select
            id="filter-type"
            className="border-input bg-background h-9 w-full min-w-0 rounded-md border px-3 text-base md:text-sm"
            value={filters.ticketType}
            onChange={(event) =>
              setFilters((current) => ({ ...current, ticketType: event.target.value }))
            }
          >
            <option value="">All</option>
            {TICKET_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-technician">Technician</Label>
          <select
            id="filter-technician"
            className="border-input bg-background h-9 w-full min-w-0 rounded-md border px-3 text-base md:text-sm"
            value={filters.assignedToId}
            onChange={(event) =>
              setFilters((current) => ({ ...current, assignedToId: event.target.value }))
            }
          >
            <option value="">All</option>
            {technicians.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-tag">Tag</Label>
          <select
            id="filter-tag"
            className="border-input bg-background h-9 w-full min-w-0 rounded-md border px-3 text-base md:text-sm"
            value={filters.tag}
            onChange={(event) =>
              setFilters((current) => ({ ...current, tag: event.target.value }))
            }
          >
            <option value="">All</option>
            {tagOptions.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-status">Status</Label>
          <select
            id="filter-status"
            className="border-input bg-background h-9 w-full min-w-0 rounded-md border px-3 text-base md:text-sm"
            value={filters.status}
            onChange={(event) =>
              setFilters((current) => ({ ...current, status: event.target.value }))
            }
          >
            <option value="">All</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>
      </div>

      {hasActiveFilters ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : error ? (
        <p className="text-destructive text-sm">{error}</p>
      ) : tickets.length === 0 ? (
        <p className="text-muted-foreground text-sm">No tickets match these filters.</p>
      ) : (
        <>
          <div className="hidden min-w-0 max-w-full md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Claim</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Device</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Assignee</TableHead>
                  <TableHead>Promise</TableHead>
                  <TableHead className="text-right">Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tickets.map((ticket) => (
                  <TableRow key={ticket.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/tickets/${ticket.id}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {ticket.ticketNo}
                      </Link>
                    </TableCell>
                    <TableCell>{ticket.claimCode}</TableCell>
                    <TableCell>{ticket.ticketType}</TableCell>
                    <TableCell>{ticket.customerName}</TableCell>
                    <TableCell>{formatPhone(ticket)}</TableCell>
                    <TableCell>{formatDevice(ticket)}</TableCell>
                    <TableCell>{ticket.status}</TableCell>
                    <TableCell>{ticket.assigneeName ?? "—"}</TableCell>
                    <TableCell>{formatPromise(ticket.promisedAt)}</TableCell>
                    <TableCell className="text-right">BDT {ticket.dueTotal}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className="flex flex-col gap-3 md:hidden">
            {tickets.map((ticket) => (
              <li
                key={ticket.id}
                className="border-border flex flex-col gap-2 rounded-lg border p-3 text-sm"
              >
                <Link
                  href={`/tickets/${ticket.id}`}
                  className="text-primary font-medium underline-offset-4 hover:underline"
                >
                  {ticket.ticketNo}
                </Link>
                <dl className="grid grid-cols-[minmax(5rem,auto)_1fr] gap-x-3 gap-y-1">
                  <dt className="text-muted-foreground">Claim</dt>
                  <dd>{ticket.claimCode}</dd>
                  <dt className="text-muted-foreground">Type</dt>
                  <dd>{ticket.ticketType}</dd>
                  <dt className="text-muted-foreground">Customer</dt>
                  <dd>{ticket.customerName}</dd>
                  <dt className="text-muted-foreground">Phone</dt>
                  <dd>{formatPhone(ticket)}</dd>
                  <dt className="text-muted-foreground">Device</dt>
                  <dd>{formatDevice(ticket)}</dd>
                  <dt className="text-muted-foreground">Status</dt>
                  <dd>{ticket.status}</dd>
                  <dt className="text-muted-foreground">Assignee</dt>
                  <dd>{ticket.assigneeName ?? "—"}</dd>
                  <dt className="text-muted-foreground">Promise</dt>
                  <dd>{formatPromise(ticket.promisedAt)}</dd>
                  <dt className="text-muted-foreground">Due</dt>
                  <dd>BDT {ticket.dueTotal}</dd>
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}