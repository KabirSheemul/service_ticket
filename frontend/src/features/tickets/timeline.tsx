"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { api, type ApiErrorBody } from "@/lib/api";

type TimelineEvent = {
  id: string;
  at: string;
  sentence: string;
  before: unknown;
  after: unknown;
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

function payloadBlock(label: string, value: unknown) {
  if (value === null || value === undefined) {
    return undefined;
  }
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <pre className="bg-muted/50 mt-1 overflow-x-auto rounded-md p-2 text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

export function Timeline() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ticketId) {
      setLoading(false);
      setEvents([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ events: TimelineEvent[] }>(
        `/api/audit/tickets/${ticketId}`,
      );
      setEvents(data.events);
    } catch (err) {
      setError(errorMessage(err, "Could not load timeline"));
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  const empty = !loading && events.length === 0;

  return (
    <section className="flex flex-col gap-3" aria-label="Ticket timeline">
      <h2 className="text-lg font-semibold">Timeline</h2>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : empty ? (
        <Card>
          <CardContent className="py-6">
            <p className="text-muted-foreground text-sm">
              No events on this ticket yet.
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
                    <p className="text-sm">{event.sentence}</p>
                    <p className="text-muted-foreground text-xs">
                      {formatWhen(event.at)}
                    </p>
                    {hasPayload ? (
                      <details className="text-sm">
                        <summary className="text-primary cursor-pointer text-xs font-medium">
                          Show change details
                        </summary>
                        <div className="mt-2 flex flex-col gap-3">
                          {payloadBlock("Before", event.before)}
                          {payloadBlock("After", event.after)}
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
    </section>
  );
}