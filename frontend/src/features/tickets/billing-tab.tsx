"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

import { PaymentsPanel } from "./payments-panel";

type ItemType =
  | "LABOR"
  | "PART"
  | "SOFTWARE_SERVICE"
  | "PRODUCT"
  | "OTHER";

type BillingItem = {
  id: string;
  itemType: string;
  description: string;
  qty: string;
  unitPrice: string;
  lineTotal: string;
  productId: string | null;
  unitCost?: string;
};

type BillingSnapshot = {
  status: string;
  items: BillingItem[];
  discount: string;
  discountReason: string | null;
  subtotal: string;
  netPayable: string;
  paidTotal: string;
  dueTotal: string;
  paymentStatus: string;
  version: number;
};

type SessionResponse = {
  permissions: string[];
};

const ITEM_TYPES: { value: ItemType; label: string }[] = [
  { value: "LABOR", label: "Labor" },
  { value: "PART", label: "Part" },
  { value: "SOFTWARE_SERVICE", label: "Software service" },
  { value: "PRODUCT", label: "Product" },
  { value: "OTHER", label: "Other" },
];

function formatBdt(value: string): string {
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) return `BDT ${value}`;
  return `BDT ${parsed.toFixed(2)}`;
}

function itemTypeLabel(value: string): string {
  return ITEM_TYPES.find((row) => row.value === value)?.label ?? value;
}

export function BillingTab() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [billing, setBilling] = useState<BillingSnapshot | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [itemType, setItemType] = useState<ItemType>("LABOR");
  const [description, setDescription] = useState("");
  const [qty, setQty] = useState("1.00");
  const [unitPrice, setUnitPrice] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [discounting, setDiscounting] = useState(false);

  const canEdit = permissions.includes("ticket.billing.edit_open");
  const canEditClosed = permissions.includes("ticket.billing.edit_closed");
  const canViewCost = permissions.includes("product.view_cost");

  const billingLocked = useMemo(() => {
    if (!billing) return true;
    if (billing.status === "DELIVERED" || billing.status === "CANCELLED") {
      return !canEditClosed;
    }
    return !canEdit;
  }, [billing, canEdit, canEditClosed]);

  const loadBilling = useCallback(async () => {
    if (!ticketId) return;
    setLoading(true);
    setError(null);
    try {
      const [session, snapshot] = await Promise.all([
        api<SessionResponse>("/api/auth/session"),
        api<BillingSnapshot>(`/api/tickets/${ticketId}/items`),
      ]);
      setPermissions(session.permissions ?? []);
      setBilling(snapshot);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load billing.");
      setBilling(null);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  async function submitLine(event: React.FormEvent) {
    event.preventDefault();
    if (!ticketId || billingLocked) return;
    setAdding(true);
    setAddError(null);
    try {
      const payload = {
        itemType,
        description: description.trim(),
        qty: qty.trim(),
        unitPrice: unitPrice.trim(),
        ...(canViewCost && unitCost.trim() !== ""
          ? { unitCost: unitCost.trim() }
          : {}),
      };
      const updated = await api<BillingSnapshot>(
        `/api/tickets/${ticketId}/items`,
        { method: "POST", body: payload } as unknown as RequestInit & {
          body?: unknown;
        },
      );
      setBilling(updated);
      setDescription("");
      setUnitPrice("");
      setUnitCost("");
      setQty("1.00");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setAddError(body?.error?.message ?? "Could not add line.");
    } finally {
      setAdding(false);
    }
  }

  async function submitDiscount(event: React.FormEvent) {
    event.preventDefault();
    if (!ticketId || !billing || billingLocked) return;
    setDiscounting(true);
    setDiscountError(null);
    try {
      const updated = await api<BillingSnapshot>(
        `/api/tickets/${ticketId}/discount`,
        {
          method: "POST",
          body: {
            amount: discountAmount.trim(),
            reason: discountReason.trim(),
            version: billing.version,
          },
        } as unknown as RequestInit & { body?: unknown },
      );
      setBilling(updated);
      setDiscountAmount("");
      setDiscountReason("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setDiscountError(body?.error?.message ?? "Could not apply discount.");
    } finally {
      setDiscounting(false);
    }
  }

  async function removeLine(itemId: string) {
    if (!ticketId || billingLocked) return;
    setAddError(null);
    try {
      const updated = await api<BillingSnapshot>(
        `/api/tickets/${ticketId}/items/${itemId}`,
        { method: "DELETE" },
      );
      setBilling(updated);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setAddError(body?.error?.message ?? "Could not remove line.");
    }
  }

  if (!ticketId) return null;

  return (
    <Card className="w-full max-w-full">
      <CardHeader>
        <CardTitle>Billing</CardTitle>
        <CardDescription>Line items, discount, and balance due.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading billing…</p>
        ) : error ? (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : billing ? (
          <>
            {billing.items.length === 0 ? (
              <p className="text-muted-foreground text-sm">No charges yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {billing.items.map((item) => (
                  <li
                    key={item.id}
                    className="border-border flex flex-col gap-1 rounded-md border p-3 text-sm sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words">{item.description}</p>
                      <p className="text-muted-foreground">
                        {itemTypeLabel(item.itemType)} · {item.qty} ×{" "}
                        {formatBdt(item.unitPrice)}
                      </p>
                      {canViewCost && item.unitCost ? (
                        <p className="text-muted-foreground text-xs">
                          Cost {formatBdt(item.unitCost)}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-medium">{formatBdt(item.lineTotal)}</span>
                      {!billingLocked ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => void removeLine(item.id)}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="font-medium">{formatBdt(billing.subtotal)}</dd>
              </div>
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="font-medium">
                  {formatBdt(billing.discount)}
                  {billing.discountReason ? (
                    <span className="text-muted-foreground block text-xs">
                      {billing.discountReason}
                    </span>
                  ) : null}
                </dd>
              </div>
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-muted-foreground">Net payable</dt>
                <dd className="font-medium">{formatBdt(billing.netPayable)}</dd>
              </div>
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-muted-foreground">Paid</dt>
                <dd className="font-medium">{formatBdt(billing.paidTotal)}</dd>
              </div>
              <div className="col-span-1 flex justify-between gap-2 border-t pt-2 sm:col-span-2">
                <dt className="font-medium">Due</dt>
                <dd className="text-lg font-semibold">{formatBdt(billing.dueTotal)}</dd>
              </div>
            </dl>

            {!billingLocked ? (
              <form
                className="flex flex-col gap-3 border-t pt-4"
                onSubmit={(event) => void submitLine(event)}
              >
                <p className="text-sm font-medium">Add charge</p>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="billing-type">Type</Label>
                  <Select
                    value={itemType}
                    onValueChange={(value) => setItemType(value as ItemType)}
                  >
                    <SelectTrigger id="billing-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ITEM_TYPES.map((row) => (
                        <SelectItem key={row.value} value={row.value}>
                          {row.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="billing-description">Description</Label>
                  <Input
                    id="billing-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="billing-qty">Qty</Label>
                    <Input
                      id="billing-qty"
                      inputMode="decimal"
                      value={qty}
                      onChange={(event) => setQty(event.target.value)}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="billing-price">Unit price</Label>
                    <Input
                      id="billing-price"
                      inputMode="decimal"
                      value={unitPrice}
                      onChange={(event) => setUnitPrice(event.target.value)}
                      required
                    />
                  </div>
                </div>
                {canViewCost ? (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="billing-cost">Unit cost (optional)</Label>
                    <Input
                      id="billing-cost"
                      inputMode="decimal"
                      value={unitCost}
                      onChange={(event) => setUnitCost(event.target.value)}
                    />
                  </div>
                ) : null}
                {addError ? (
                  <p className="text-destructive text-sm" role="alert">
                    {addError}
                  </p>
                ) : null}
                <Button type="submit" disabled={adding} className="w-full sm:w-auto">
                  {adding ? "Adding…" : "Add line"}
                </Button>
              </form>
            ) : null}

            {!billingLocked ? (
              <form
                className="flex flex-col gap-3 border-t pt-4"
                onSubmit={(event) => void submitDiscount(event)}
              >
                <p className="text-sm font-medium">Discount</p>
                <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="billing-discount">Amount</Label>
                    <Input
                      id="billing-discount"
                      inputMode="decimal"
                      value={discountAmount}
                      onChange={(event) => setDiscountAmount(event.target.value)}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="billing-discount-reason">Reason</Label>
                    <Input
                      id="billing-discount-reason"
                      value={discountReason}
                      onChange={(event) => setDiscountReason(event.target.value)}
                      required
                    />
                  </div>
                </div>
                {discountError ? (
                  <p className="text-destructive text-sm" role="alert">
                    {discountError}
                  </p>
                ) : null}
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={discounting}
                  className="w-full sm:w-auto"
                >
                  {discounting ? "Saving…" : "Apply discount"}
                </Button>
              </form>
            ) : null}
          </>
        ) : null}

        <PaymentsPanel />
      </CardContent>
    </Card>
  );
}