"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

type ExpenseRow = {
  id: string;
  category: string;
  amount: string;
  method: string;
  note: string | null;
  spentAt: string;
};

const CATEGORIES = [
  "PARTS_PURCHASE",
  "RENT",
  "UTILITIES",
  "SALARY",
  "TRANSPORT",
  "MISC",
] as const;

const METHODS = ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "ADJUSTMENT"] as const;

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

export default function ExpensesPage() {
  const [date, setDate] = useState(dhakaToday);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("MISC");
  const [method, setMethod] = useState<(typeof METHODS)[number]>("CASH");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (selectedDate: string) => {
    setLoading(true);
    setError(null);
    try {
      const [session, list] = await Promise.all([
        api<{ permissions: string[] }>("/api/auth/session"),
        api<{ expenses: ExpenseRow[] }>(
          `/api/accounts/expenses?date=${encodeURIComponent(selectedDate)}`,
        ),
      ]);
      setCanManage(session.permissions.includes("accounts.manage"));
      setExpenses(list.expenses);
    } catch (caught) {
      setExpenses([]);
      setError(errorMessage(caught, "Could not load expenses."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(date);
  }, [date, load]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canManage) return;
    setSaving(true);
    setFormError(null);
    try {
      const body: Record<string, string> = { category, amount: amount.trim(), method };
      if (note.trim() !== "") body.note = note.trim();
      await api("/api/accounts/expenses", {
        method: "POST",
        body,
      } as unknown as Parameters<typeof api>[1]);
      setAmount("");
      setNote("");
      await load(date);
    } catch (caught) {
      setFormError(errorMessage(caught, "Could not record expense."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-w-0 w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Label htmlFor="expenses-date">Date</Label>
        <Input
          id="expenses-date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </div>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Record expense</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-3" onSubmit={(event) => void onSubmit(event)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="expense-category">Category</Label>
                  <select
                    id="expense-category"
                    className="border-input bg-background h-9 w-full min-w-0 rounded-md border px-3 text-base md:text-sm"
                    value={category}
                    onChange={(event) =>
                      setCategory(event.target.value as (typeof CATEGORIES)[number])
                    }
                  >
                    {CATEGORIES.map((item) => (
                      <option key={item} value={item}>
                        {item.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="expense-method">Method</Label>
                  <select
                    id="expense-method"
                    className="border-input bg-background h-9 w-full min-w-0 rounded-md border px-3 text-base md:text-sm"
                    value={method}
                    onChange={(event) =>
                      setMethod(event.target.value as (typeof METHODS)[number])
                    }
                  >
                    {METHODS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="expense-amount">Amount (BDT)</Label>
                <Input
                  id="expense-amount"
                  inputMode="decimal"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="expense-note">Note</Label>
                <Input
                  id="expense-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>
              {formError ? <p className="text-destructive text-sm">{formError}</p> : null}
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Record expense"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Today&apos;s expenses</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading expenses…</p>
          ) : expenses.length === 0 ? (
            <p className="text-muted-foreground text-sm">No expenses for this day.</p>
          ) : (
            expenses.map((row) => (
              <div key={row.id} className="flex flex-col gap-1 border-b pb-3 last:border-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {row.category.replaceAll("_", " ")} · {row.method}
                  </span>
                  <span className="font-semibold">BDT {row.amount}</span>
                </div>
                {row.note ? (
                  <p className="text-muted-foreground text-xs">{row.note}</p>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}