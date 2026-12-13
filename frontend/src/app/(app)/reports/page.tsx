"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, type ApiErrorBody } from "@/lib/api";

type SessionResponse = {
  permissions: string[];
};

type RevenueReport = {
  from: string;
  to: string;
  rows: { ticketType: string; netPayable: string }[];
  total: string;
};

type WorkloadReport = {
  from: string;
  to: string;
  rows: {
    userId: string;
    fullName: string;
    assignedCount: number;
    deliveredCount: number;
  }[];
  assignedTotal: number;
  deliveredTotal: number;
};

type PaymentsReport = {
  from: string;
  to: string;
  rows: { method: string; amount: string }[];
  total: string;
};

function todayDhaka(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatBdt(value: string): string {
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) return `BDT ${value}`;
  return `BDT ${parsed.toFixed(2)}`;
}

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "error" in err) {
    return (err as ApiErrorBody).error.message;
  }
  return fallback;
}

function isForbidden(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === "object" &&
    "error" in err &&
    (err as ApiErrorBody).error.code === "FORBIDDEN"
  );
}

function rangeQuery(from: string, to: string): string {
  const params = new URLSearchParams({ from, to });
  return `?${params.toString()}`;
}

async function downloadCsv(path: string, filename: string): Promise<void> {
  const response = await fetch(path, { credentials: "include" });
  if (!response.ok) {
    const data: unknown = await response.json();
    throw data;
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [from, setFrom] = useState(todayDhaka);
  const [to, setTo] = useState(todayDhaka);
  const [revenue, setRevenue] = useState<RevenueReport | null>(null);
  const [workload, setWorkload] = useState<WorkloadReport | null>(null);
  const [payments, setPayments] = useState<PaymentsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  useEffect(() => {
    void api<SessionResponse>("/api/auth/session")
      .then((session) => {
        setAllowed(session.permissions.includes("report.view"));
      })
      .catch(() => setAllowed(false));
  }, []);

  const loadReports = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setError(null);
    const qs = rangeQuery(from, to);
    try {
      const [rev, work, pay] = await Promise.all([
        api<RevenueReport>(`/api/reports/revenue${qs}`),
        api<WorkloadReport>(`/api/reports/workload${qs}`),
        api<PaymentsReport>(`/api/reports/payments${qs}`),
      ]);
      setRevenue(rev);
      setWorkload(work);
      setPayments(pay);
    } catch (err) {
      if (isForbidden(err)) {
        setAllowed(false);
      } else {
        setError(errorMessage(err, "Could not load reports"));
      }
      setRevenue(null);
      setWorkload(null);
      setPayments(null);
    } finally {
      setLoading(false);
    }
  }, [allowed, from, to]);

  useEffect(() => {
    if (allowed === true) {
      void loadReports();
    } else if (allowed === false) {
      setLoading(false);
    }
  }, [allowed, loadReports]);

  async function onDownload(kind: "revenue" | "workload" | "payments") {
    setCsvError(null);
    const qs = `${rangeQuery(from, to)}&format=csv`;
    try {
      await downloadCsv(`/api/reports/${kind}${qs}`, `${kind}-${from}-to-${to}.csv`);
    } catch (err) {
      setCsvError(errorMessage(err, "Could not download CSV"));
    }
  }

  if (allowed === false) {
    return (
      <section className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          Your role cannot open shop reports.
        </p>
      </section>
    );
  }

  if (allowed === null) {
    return (
      <p className="text-muted-foreground text-sm">Loading…</p>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="text-muted-foreground text-sm">
          Revenue, technician workload, and payment totals for a date range in
          Dhaka time.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <div className="grid w-full gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reports-from">From</Label>
            <Input
              id="reports-from"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="w-full"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reports-to">To</Label>
            <Input
              id="reports-to"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="w-full"
            />
          </div>
        </div>
        {error ? (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : null}
        {csvError ? (
          <p className="text-destructive text-sm" role="alert">
            {csvError}
          </p>
        ) : null}
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Revenue by ticket type</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void onDownload("revenue")}
          >
            Download CSV
          </Button>
        </CardHeader>
        <CardContent className="min-w-0 max-w-full overflow-x-auto">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ticket type</TableHead>
                    <TableHead className="text-right">Net payable</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {revenue?.rows.length ? (
                    revenue.rows.map((row) => (
                      <TableRow key={row.ticketType}>
                        <TableCell>{row.ticketType}</TableCell>
                        <TableCell className="text-right">
                          {formatBdt(row.netPayable)}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={2} className="text-muted-foreground">
                        No tickets in range
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              <p className="mt-3 text-sm font-medium">
                Total: {formatBdt(revenue?.total ?? "0.00")}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Technician workload</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void onDownload("workload")}
          >
            Download CSV
          </Button>
        </CardHeader>
        <CardContent className="min-w-0 max-w-full overflow-x-auto">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Technician</TableHead>
                    <TableHead className="text-right">Assigned</TableHead>
                    <TableHead className="text-right">Delivered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workload?.rows.length ? (
                    workload.rows.map((row) => (
                      <TableRow key={row.userId}>
                        <TableCell>{row.fullName}</TableCell>
                        <TableCell className="text-right">
                          {row.assignedCount}
                        </TableCell>
                        <TableCell className="text-right">
                          {row.deliveredCount}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-muted-foreground">
                        No assignments in range
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              <p className="mt-3 text-sm">
                Assigned total: {workload?.assignedTotal ?? 0} · Delivered total:{" "}
                {workload?.deliveredTotal ?? 0}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Payments by method</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void onDownload("payments")}
          >
            Download CSV
          </Button>
        </CardHeader>
        <CardContent className="min-w-0 max-w-full overflow-x-auto">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments?.rows.length ? (
                    payments.rows.map((row) => (
                      <TableRow key={row.method}>
                        <TableCell>{row.method}</TableCell>
                        <TableCell className="text-right">
                          {formatBdt(row.amount)}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={2} className="text-muted-foreground">
                        No payments in range
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              <p className="mt-3 text-sm font-medium">
                Total: {formatBdt(payments?.total ?? "0.00")}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}