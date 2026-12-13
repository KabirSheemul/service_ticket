"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

type DayCloseResponse = {
  date: string;
  expectedCash: string;
  closingCash: string | null;
  varianceNote: string | null;
  closedAt: string | null;
};

type SessionResponse = {
  user: { role: string };
  permissions: string[];
};

function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "error" in err) {
    return (err as ApiErrorBody).error.message;
  }
  return fallback;
}

export default function DayClosePage() {
  const [date, setDate] = useState(dhakaToday);
  const [snapshot, setSnapshot] = useState<DayCloseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [closingCash, setClosingCash] = useState("");
  const [varianceNote, setVarianceNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (selectedDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const [session, body] = await Promise.all([
        api<SessionResponse>("/api/auth/session"),
        api<DayCloseResponse>(
          `/api/accounts/day-close?date=${encodeURIComponent(selectedDate)}`,
        ),
      ]);
      setCanManage(session.permissions.includes("accounts.manage"));
      setIsOwner(session.user.role === "OWNER");
      setSnapshot(body);
      setClosingCash(body.closingCash ?? "");
      setVarianceNote(body.varianceNote ?? "");
    } catch (caught) {
      setSnapshot(null);
      setError(errorMessage(caught, "Could not load day close."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(date);
  }, [date, load]);

  const closed = Boolean(snapshot?.closedAt);
  const canSubmit = canManage && (!closed || isOwner);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setFormError(null);
    try {
      const payload: Record<string, string> = { date };
      if (!closed && closingCash.trim() !== "") payload.closingCash = closingCash.trim();
      if (varianceNote.trim() !== "") payload.varianceNote = varianceNote.trim();
      const body = await api<DayCloseResponse>("/api/accounts/day-close", {
        method: "POST",
        body: payload,
      } as unknown as Parameters<typeof api>[1]);
      setSnapshot(body);
      setClosingCash(body.closingCash ?? "");
      setVarianceNote(body.varianceNote ?? "");
    } catch (caught) {
      setFormError(errorMessage(caught, "Could not save day close."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Label htmlFor="day-close-date">Date</Label>
        <Input
          id="day-close-date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </div>

      {error ? (
        <Card>
          <CardContent className="pt-6 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading day close…</p>
      ) : snapshot ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Day close</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid gap-2 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-muted-foreground">Expected cash</span>
                <span className="font-semibold">BDT {snapshot.expectedCash}</span>
              </div>
              {snapshot.closedAt ? (
                <p className="text-muted-foreground text-xs">
                  Closed {new Date(snapshot.closedAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}
                </p>
              ) : null}
            </div>

            {canManage ? (
              <form className="flex flex-col gap-3" onSubmit={(event) => void onSubmit(event)}>
                {!closed ? (
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="closing-cash">Counted closing cash (BDT)</Label>
                    <Input
                      id="closing-cash"
                      inputMode="decimal"
                      value={closingCash}
                      onChange={(event) => setClosingCash(event.target.value)}
                    />
                  </div>
                ) : (
                  <div className="text-sm">
                    <span className="text-muted-foreground">Counted cash: </span>
                    <span className="font-medium">
                      {snapshot.closingCash ? `BDT ${snapshot.closingCash}` : "—"}
                    </span>
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  <Label htmlFor="variance-note">Variance note</Label>
                  <Input
                    id="variance-note"
                    value={varianceNote}
                    disabled={closed && !isOwner}
                    onChange={(event) => setVarianceNote(event.target.value)}
                  />
                  {closed && !isOwner ? (
                    <p className="text-muted-foreground text-xs">
                      Only the owner can edit the note after close.
                    </p>
                  ) : null}
                </div>
                {formError ? <p className="text-destructive text-sm">{formError}</p> : null}
                {canSubmit ? (
                  <Button type="submit" disabled={saving}>
                    {saving ? "Saving…" : closed ? "Update note" : "Close day"}
                  </Button>
                ) : null}
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}