"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, type ApiErrorBody } from "@/lib/api";

const PAYMENT_METHODS = [
  { value: "CASH", label: "Cash" },
  { value: "BKASH", label: "bKash" },
  { value: "NAGAD", label: "Nagad" },
  { value: "ROCKET", label: "Rocket" },
  { value: "BANK", label: "Bank" },
  { value: "ADJUSTMENT", label: "Adjustment" },
] as const;

type PaymentRow = {
  id: string;
  entryType: string;
  method: string;
  amount: string;
  txid: string | null;
  voidedAt: string | null;
};

type PaymentSnapshot = {
  payments: PaymentRow[];
  dueTotal: string;
  paidTotal: string;
  paymentStatus: string;
  version: number;
};

type TicketSlice = {
  status: string;
  ticketType: string;
  deliveryFrozen: boolean;
  version: number;
};

type SessionResponse = {
  permissions: string[];
};

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "error" in err) {
    return (err as ApiErrorBody).error.message;
  }
  return fallback;
}

function formatBdt(value: string): string {
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) return `BDT ${value}`;
  return `BDT ${parsed.toFixed(2)}`;
}

function methodLabel(value: string): string {
  return PAYMENT_METHODS.find((row) => row.value === value)?.label ?? value;
}

function canDeliverTicket(ticket: TicketSlice): boolean {
  if (ticket.deliveryFrozen) return false;
  if (ticket.status === "READY" || ticket.status === "UNCLAIMED") return true;
  if (
    ticket.status === "RECEIVED" &&
    (ticket.ticketType === "SALE_PRODUCT" || ticket.ticketType === "SALE_SOFTWARE")
  ) {
    return true;
  }
  return false;
}

export function PaymentsPanel() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [snapshot, setSnapshot] = useState<PaymentSnapshot | null>(null);
  const [ticket, setTicket] = useState<TicketSlice | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [method, setMethod] = useState<string>("CASH");
  const [amount, setAmount] = useState("");
  const [txid, setTxid] = useState("");
  const [collecting, setCollecting] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  const [voidReason, setVoidReason] = useState<Record<string, string>>({});
  const [refundAmount, setRefundAmount] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);

  const [delivering, setDelivering] = useState(false);
  const [deliverError, setDeliverError] = useState<string | null>(null);

  const canCollect = permissions.includes("payment.collect");
  const canVoid = permissions.includes("payment.void");

  const showDeliver = useMemo(
    () => (ticket ? canDeliverTicket(ticket) : false),
    [ticket],
  );

  const load = useCallback(async () => {
    if (!ticketId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [session, payments, ticketData] = await Promise.all([
        api<SessionResponse>("/api/auth/session"),
        api<PaymentSnapshot>(`/api/tickets/${ticketId}/payments`),
        api<TicketSlice>(`/api/tickets/${ticketId}`),
      ]);
      setPermissions(session.permissions);
      setSnapshot(payments);
      setTicket({
        status: ticketData.status,
        ticketType: ticketData.ticketType,
        deliveryFrozen: ticketData.deliveryFrozen,
        version: ticketData.version,
      });
    } catch (err) {
      setError(errorMessage(err, "Could not load payments"));
      setSnapshot(null);
      setTicket(null);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ticketId) {
    return null;
  }

  function applyMutation(result: PaymentSnapshot) {
    setSnapshot(result);
    setTicket((prev) =>
      prev ? { ...prev, version: result.version } : prev,
    );
  }

  async function onCollect(event: React.FormEvent) {
    event.preventDefault();
    if (!canCollect) return;
    setCollecting(true);
    setCollectError(null);
    try {
      const body: Record<string, string> = {
        method,
        amount: amount.trim(),
      };
      if (txid.trim() !== "") body.txid = txid.trim();
      const result = await api<PaymentSnapshot & { payment: PaymentRow }>(
        `/api/tickets/${ticketId}/payments`,
        {
          method: "POST",
          body,
        } as unknown as Parameters<typeof api>[1],
      );
      applyMutation({
        payments: [...(snapshot?.payments ?? []), result.payment],
        dueTotal: result.dueTotal,
        paidTotal: result.paidTotal,
        paymentStatus: result.paymentStatus,
        version: result.version,
      });
      setAmount("");
      setTxid("");
    } catch (err) {
      setCollectError(errorMessage(err, "Could not record payment"));
    } finally {
      setCollecting(false);
    }
  }

  async function onVoid(paymentId: string) {
    const reason = (voidReason[paymentId] ?? "").trim();
    if (reason === "") {
      setCollectError("Void reason is required");
      return;
    }
    setActingId(paymentId);
    setCollectError(null);
    try {
      const result = await api<PaymentSnapshot & { payment: PaymentRow }>(
        `/api/payments/${paymentId}/void`,
        {
          method: "POST",
          body: { reason },
        } as unknown as Parameters<typeof api>[1],
      );
      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          payments: prev.payments.map((row) =>
            row.id === paymentId ? result.payment : row,
          ),
          dueTotal: result.dueTotal,
          paidTotal: result.paidTotal,
          paymentStatus: result.paymentStatus,
          version: result.version,
        };
      });
      setTicket((prev) =>
        prev ? { ...prev, version: result.version } : prev,
      );
    } catch (err) {
      setCollectError(errorMessage(err, "Could not void payment"));
    } finally {
      setActingId(null);
    }
  }

  async function onRefund(paymentId: string) {
    const value = (refundAmount[paymentId] ?? "").trim();
    if (value === "") return;
    setActingId(paymentId);
    setCollectError(null);
    try {
      const result = await api<PaymentSnapshot & { payment: PaymentRow }>(
        `/api/payments/${paymentId}/refund`,
        {
          method: "POST",
          body: { amount: value },
        } as unknown as Parameters<typeof api>[1],
      );
      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          payments: [...prev.payments, result.payment],
          dueTotal: result.dueTotal,
          paidTotal: result.paidTotal,
          paymentStatus: result.paymentStatus,
          version: result.version,
        };
      });
      setTicket((prev) =>
        prev ? { ...prev, version: result.version } : prev,
      );
      setRefundAmount((prev) => ({ ...prev, [paymentId]: "" }));
    } catch (err) {
      setCollectError(errorMessage(err, "Could not refund payment"));
    } finally {
      setActingId(null);
    }
  }

  async function onDeliver() {
    if (!ticket) return;
    setDelivering(true);
    setDeliverError(null);
    try {
      const result = await api<{
        status: string;
        version: number;
      }>(`/api/tickets/${ticketId}/deliver`, {
        method: "POST",
        body: { version: ticket.version },
      } as unknown as Parameters<typeof api>[1]);
      setTicket((prev) =>
        prev
          ? { ...prev, status: result.status, version: result.version }
          : prev,
      );
    } catch (err) {
      setDeliverError(errorMessage(err, "Could not deliver ticket"));
    } finally {
      setDelivering(false);
    }
  }

  const needsTxid = method === "BKASH" || method === "NAGAD" || method === "ROCKET" || method === "BANK";

  return (
    <section className="min-w-0 max-w-full space-y-4 border-t pt-4">
      <header className="space-y-1">
        <h3 className="text-sm font-medium">Payments</h3>
        {snapshot ? (
          <p className="text-muted-foreground text-sm">
            Paid {formatBdt(snapshot.paidTotal)} · Due {formatBdt(snapshot.dueTotal)} ·{" "}
            {snapshot.paymentStatus.replaceAll("_", " ").toLowerCase()}
          </p>
        ) : null}
      </header>

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading payments…</p>
      ) : null}
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {snapshot && snapshot.payments.length === 0 ? (
        <p className="text-muted-foreground text-sm">No payments recorded yet.</p>
      ) : null}

      {snapshot && snapshot.payments.length > 0 ? (
        <ul className="space-y-3">
          {snapshot.payments.map((payment) => (
            <li
              key={payment.id}
              className="space-y-2 rounded-md border p-3 text-sm"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">
                  {payment.entryType === "REFUND" ? "Refund" : "Payment"} ·{" "}
                  {methodLabel(payment.method)}
                </span>
                <span>{formatBdt(payment.amount)}</span>
              </div>
              {payment.txid ? (
                <p className="text-muted-foreground text-xs">TxID: {payment.txid}</p>
              ) : null}
              {payment.voidedAt ? (
                <p className="text-destructive text-xs">Voided</p>
              ) : null}
              {canVoid &&
              payment.entryType === "PAYMENT" &&
              !payment.voidedAt ? (
                <div className="space-y-2">
                  <Input
                    className="w-full"
                    placeholder="Void reason"
                    value={voidReason[payment.id] ?? ""}
                    onChange={(event) =>
                      setVoidReason((prev) => ({
                        ...prev,
                        [payment.id]: event.target.value,
                      }))
                    }
                  />
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      type="button"
                      variant="destructive"
                      className="w-full"
                      disabled={actingId === payment.id}
                      onClick={() => void onVoid(payment.id)}
                    >
                      {actingId === payment.id ? "Voiding…" : "Void"}
                    </Button>
                    <Input
                      className="w-full"
                      placeholder="Refund amount"
                      inputMode="decimal"
                      value={refundAmount[payment.id] ?? ""}
                      onChange={(event) =>
                        setRefundAmount((prev) => ({
                          ...prev,
                          [payment.id]: event.target.value,
                        }))
                      }
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      disabled={actingId === payment.id}
                      onClick={() => void onRefund(payment.id)}
                    >
                      {actingId === payment.id ? "Refunding…" : "Refund"}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canCollect ? (
        <form onSubmit={onCollect} className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="payment-method">Method</Label>
            <Select
              value={method}
              onValueChange={(value) => {
                if (value) setMethod(value);
              }}
            >
              <SelectTrigger id="payment-method" className="w-full">
                <SelectValue placeholder="Payment method" />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((row) => (
                  <SelectItem key={row.value} value={row.value}>
                    {row.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-amount">Amount (BDT)</Label>
            <Input
              id="payment-amount"
              className="w-full"
              inputMode="decimal"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          {needsTxid ? (
            <div className="space-y-2">
              <Label htmlFor="payment-txid">Transaction ID</Label>
              <Input
                id="payment-txid"
                className="w-full"
                required
                value={txid}
                onChange={(event) => setTxid(event.target.value)}
              />
            </div>
          ) : null}
          {collectError ? (
            <p className="text-destructive text-sm" role="alert">
              {collectError}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={collecting}>
            {collecting ? "Recording…" : "Record payment"}
          </Button>
        </form>
      ) : null}

      {showDeliver ? (
        <div className="space-y-2">
          {deliverError ? (
            <p className="text-destructive text-sm" role="alert">
              {deliverError}
            </p>
          ) : null}
          <Button
            type="button"
            className="w-full"
            disabled={delivering}
            onClick={() => void onDeliver()}
          >
            {delivering ? "Delivering…" : "Deliver ticket"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}