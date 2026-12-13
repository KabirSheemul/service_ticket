"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

type SessionResponse = {
  user: { id: string; fullName: string };
};

type AuditEventRow = {
  id: string;
  action: string;
  ticketId: string | null;
  customerId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  summary: string | null;
  createdAt: string;
  before: unknown;
  after: unknown;
};

type AuditListResponse = {
  events: AuditEventRow[];
  pageSize: number;
  nextCursor: string | null;
};

type Filters = {
  ticketId: string;
  customerId: string;
  actorUserId: string;
  action: string;
  from: string;
  to: string;
};

const emptyFilters: Filters = {
  ticketId: "",
  customerId: "",
  actorUserId: "",
  action: "",
  from: "",
  to: "",
};

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "error" in err) {
    return (err as ApiErrorBody).error.message;
  }
  return fallback;
}

function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function buildQuery(filters: Filters, cursor?: string | null): string {
  const params = new URLSearchParams();
  if (filters.ticketId.trim()) params.set("ticketId", filters.ticketId.trim());
  if (filters.customerId.trim()) params.set("customerId", filters.customerId.trim());
  if (filters.actorUserId.trim()) params.set("actorUserId", filters.actorUserId.trim());
  if (filters.action.trim()) params.set("action", filters.action.trim());
  if (filters.from.trim()) params.set("from", filters.from.trim());
  if (filters.to.trim()) params.set("to", filters.to.trim());
  if (cursor) {
    params.set("cursor", cursor);
  } else {
    params.set("page", "1");
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "?page=1";
}

function headline(event: AuditEventRow): string {
  if (event.summary) return event.summary;
  const who = event.actorName ?? "Someone";
  return `${who} · ${event.action}`;
}

export default function AuditPage() {
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [draft, setDraft] = useState<Filters>(emptyFilters);
  const [events, setEvents] = useState<AuditEventRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (cursor?: string | null, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const path = `/api/audit${buildQuery(filters, cursor)}`;
        const data = await api<AuditListResponse>(path);
        setEvents((prev) => (append ? [...prev, ...data.events] : data.events));
        setNextCursor(data.nextCursor);
      } catch (err) {
        setError(errorMessage(err, "Could not load audit log"));
        if (!append) setEvents([]);
        setNextCursor(null);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [filters],
  );

  useEffect(() => {
    void api<SessionResponse>("/api/auth/session")
      .then((session) => setSessionUserId(session.user.id))
      .catch(() => setSessionUserId(null));
  }, []);

  useEffect(() => {
    void loadPage(null, false);
  }, [loadPage]);

  function onApplyFilters(event: React.FormEvent) {
    event.preventDefault();
    setFilters({ ...draft });
  }

  function onMyActivity() {
    if (!sessionUserId) return;
    const next = { ...draft, actorUserId: sessionUserId };
    setDraft(next);
    setFilters(next);
  }

  const empty = !loading && events.length === 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Audit</h1>
        <p className="text-muted-foreground text-sm">
          Shop activity with filters for tickets, customers, and staff.
        </p>
      </div>

      <form
        onSubmit={onApplyFilters}
        className="flex flex-col gap-3 rounded-lg border bg-card p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-ticket">Ticket ID</Label>
            <Input
              id="audit-ticket"
              value={draft.ticketId}
              onChange={(e) => setDraft((f) => ({ ...f, ticketId: e.target.value }))}
              placeholder="UUID"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-customer">Customer ID</Label>
            <Input
              id="audit-customer"
              value={draft.customerId}
              onChange={(e) => setDraft((f) => ({ ...f, customerId: e.target.value }))}
              placeholder="UUID"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-actor">Actor user ID</Label>
            <Input
              id="audit-actor"
              value={draft.actorUserId}
              onChange={(e) => setDraft((f) => ({ ...f, actorUserId: e.target.value }))}
              placeholder="UUID"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-action">Action</Label>
            <Input
              id="audit-action"
              value={draft.action}
              onChange={(e) => setDraft((f) => ({ ...f, action: e.target.value }))}
              placeholder="TICKET_CREATED"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-from">From (Dhaka)</Label>
            <Input
              id="audit-from"
              type="date"
              value={draft.from}
              onChange={(e) => setDraft((f) => ({ ...f, from: e.target.value }))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-to">To (Dhaka)</Label>
            <Input
              id="audit-to"
              type="date"
              value={draft.to}
              onChange={(e) => setDraft((f) => ({ ...f, to: e.target.value }))}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button type="submit" size="sm">
            Apply filters
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!sessionUserId}
            onClick={onMyActivity}
          >
            My activity
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setDraft(emptyFilters);
              setFilters(emptyFilters);
            }}
          >
            Clear
          </Button>
        </div>
      </form>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : empty ? (
        <Card>
          <CardContent className="py-8">
            <p className="text-muted-foreground text-sm">
              No audit events for this filter.
            </p>
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((event) => {
            const hasPayload =
              (event.before !== null && event.before !== undefined) ||
              (event.after !== null && event.after !== undefined);
            return (
              <li key={event.id}>
                <Card>
                  <CardContent className="flex flex-col gap-2 py-4">
                    <p className="text-sm font-medium">{headline(event)}</p>
                    <p className="text-muted-foreground text-xs">
                      {formatWhen(event.createdAt)} · {event.action}
                    </p>
                    {event.ticketId ? (
                      <p className="text-muted-foreground text-xs">Ticket {event.ticketId}</p>
                    ) : null}
                    {hasPayload ? (
                      <details className="text-sm">
                        <summary className="text-primary cursor-pointer text-xs font-medium">
                          Show before / after
                        </summary>
                        <div className="mt-2 flex flex-col gap-3">
                          {event.before !== null && event.before !== undefined ? (
                            <div className="space-y-1">
                              <p className="text-muted-foreground text-xs font-medium">Before</p>
                              <pre className="bg-muted/50 overflow-x-auto rounded-md p-2 text-xs">
                                {JSON.stringify(event.before, null, 2)}
                              </pre>
                            </div>
                          ) : null}
                          {event.after !== null && event.after !== undefined ? (
                            <div className="space-y-1">
                              <p className="text-muted-foreground text-xs font-medium">After</p>
                              <pre className="bg-muted/50 overflow-x-auto rounded-md p-2 text-xs">
                                {JSON.stringify(event.after, null, 2)}
                              </pre>
                            </div>
                          ) : null}
                        </div>
                      </details>
                    ) : null}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {nextCursor ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={loadingMore}
          onClick={() => void loadPage(nextCursor, true)}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      ) : null}
    </section>
  );
}