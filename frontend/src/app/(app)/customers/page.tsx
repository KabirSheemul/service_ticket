"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, type ApiErrorBody } from "@/lib/api";

type CustomerRow = {
  id: string;
  name: string;
  phonePrimary: string | null;
  customerType: string;
  dueBalance: string;
};

export default function CustomersPage() {
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ customers: CustomerRow[] }>(
        `/api/customers?q=${encodeURIComponent(q)}`,
      );
      setCustomers(data.customers);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load customers.");
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(query);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  const empty = !loading && customers.length === 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
          <p className="text-muted-foreground text-sm">
            Search by phone or name for the counter.
          </p>
        </div>
        <Link href="/customers/new" className={buttonVariants({ size: "sm" })}>
          New customer
        </Link>
      </div>

      <div className="flex flex-col gap-3">
        <Input
          aria-label="Search customers"
          placeholder="Phone or name"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-full"
        />

        {error ? (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : empty ? (
          <Card>
            <CardContent className="flex flex-col items-start gap-3 py-8">
              <p className="text-muted-foreground text-sm">
                {query.trim()
                  ? "No customers match this search."
                  : "No customers yet. Create the first one."}
              </p>
              <Link href="/customers/new" className={buttonVariants({ size: "sm" })}>
                Create customer
              </Link>
            </CardContent>
          </Card>
        ) : (
          <ul className="flex flex-col gap-2">
            {customers.map((customer) => (
              <li key={customer.id}>
                <Link
                  href={`/customers/${customer.id}`}
                  className="block rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
                >
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">{customer.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {customer.phonePrimary ?? "No phone"} · {customer.customerType}
                      </p>
                    </div>
                    <p className="text-sm tabular-nums">BDT {customer.dueBalance}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}