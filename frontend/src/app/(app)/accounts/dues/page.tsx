"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { api, type ApiErrorBody } from "@/lib/api";

type DueRow = {
  id: string;
  name: string;
  phone: string | null;
  bucket: string;
  totalDue: string;
  ticketCount: number;
};

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "error" in err) {
    return (err as ApiErrorBody).error.message;
  }
  return fallback;
}

export default function DuesPage() {
  const [dues, setDues] = useState<DueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ dues: DueRow[] }>("/api/accounts/dues");
      setDues(data.dues);
    } catch (caught) {
      setDues([]);
      setError(errorMessage(caught, "Could not load customer dues."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const empty = !loading && dues.length === 0 && !error;

  return (
    <section className="flex flex-col gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Customer dues</h1>
        <p className="text-muted-foreground text-sm">
          Outstanding ticket balances by aging bucket.
        </p>
      </div>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading dues…</p>
      ) : empty ? (
        <Card>
          <CardContent className="py-8">
            <p className="text-muted-foreground text-sm">Nobody owes money.</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {dues.map((row) => (
            <li key={row.id}>
              <Link
                href={`/customers/${row.id}`}
                className="block rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="font-medium">{row.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {row.phone ?? "No phone"}
                      </p>
                    </div>
                    <p className="text-sm font-medium tabular-nums sm:text-right">
                      BDT {row.totalDue}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
                    <span>Bucket {row.bucket} days</span>
                    <span>
                      {row.ticketCount} ticket{row.ticketCount === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}