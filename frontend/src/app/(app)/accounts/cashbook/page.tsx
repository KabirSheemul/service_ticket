"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

type MethodTotal = {
  method: string;
  payments: string;
  refunds: string;
  expenses: string;
  net: string;
};

type CashbookResponse = {
  date: string;
  expectedCash: string;
  mfsIn: string;
  methods: MethodTotal[];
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

function formatBdt(value: string): string {
  return `BDT ${value}`;
}

export default function CashbookPage() {
  const [date, setDate] = useState(dhakaToday);
  const [data, setData] = useState<CashbookResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selectedDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await api<CashbookResponse>(
        `/api/accounts/cashbook?date=${encodeURIComponent(selectedDate)}`,
      );
      setData(response);
    } catch (caught) {
      setData(null);
      setError(errorMessage(caught, "Could not load cashbook."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(date);
  }, [date, load]);

  const activeMethods =
    data?.methods.filter(
      (row) =>
        row.payments !== "0.00" ||
        row.refunds !== "0.00" ||
        row.expenses !== "0.00",
    ) ?? [];

  return (
    <div className="flex min-w-0 w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor="cashbook-date">Date</Label>
          <Input
            id="cashbook-date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <Button type="button" variant="secondary" onClick={() => void load(date)}>
          Refresh
        </Button>
      </div>

      {error ? (
        <Card>
          <CardContent className="pt-6 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading cashbook…</p>
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Expected cash</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-semibold">
                {formatBdt(data.expectedCash)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">MFS in</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-semibold">
                {formatBdt(data.mfsIn)}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">By method</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {activeMethods.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No payments or expenses for this day.
                </p>
              ) : (
                activeMethods.map((row) => (
                  <div
                    key={row.method}
                    className="flex flex-col gap-1 border-b pb-3 last:border-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{row.method}</span>
                      <span className="font-semibold">{formatBdt(row.net)}</span>
                    </div>
                    <p className="text-muted-foreground text-xs">
                      Payments {formatBdt(row.payments)} · Refunds {formatBdt(row.refunds)} ·
                      Expenses {formatBdt(row.expenses)}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}