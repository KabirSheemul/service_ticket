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
import { api, type ApiErrorBody } from "@/lib/api";

type BillingItem = {
  id: string;
  itemType: string;
  description: string;
  qty: string;
  unitPrice: string;
  lineTotal: string;
  productId: string | null;
};

type BillingSnapshot = {
  status: string;
  items: BillingItem[];
  version: number;
};

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  sellPrice: string;
  stockQty: string;
};

type ProductList = { products: ProductRow[] };

type SessionResponse = { permissions: string[] };

function formatBdt(value: string): string {
  const parsed = Number.parseFloat(value);
  if (Number.isNaN(parsed)) return `BDT ${value}`;
  return `BDT ${parsed.toFixed(2)}`;
}

export function PartsTab() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [billing, setBilling] = useState<BillingSnapshot | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [issueQty, setIssueQty] = useState("1.00");
  const [issuePrice, setIssuePrice] = useState("");
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);

  const [returnQtyByItem, setReturnQtyByItem] = useState<Record<string, string>>({});
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returningId, setReturningId] = useState<string | null>(null);

  const canIssue = permissions.includes("stock.issue");

  const partLines = useMemo(
    () => (billing?.items ?? []).filter((item) => item.productId !== null),
    [billing],
  );

  const selectedProduct = useMemo(
    () => products.find((row) => row.id === selectedProductId) ?? null,
    [products, selectedProductId],
  );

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
      setError(body?.error?.message ?? "Could not load parts.");
      setBilling(null);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  useEffect(() => {
    if (!canIssue || search.trim().length < 1) {
      setProducts([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void (async () => {
        setSearching(true);
        try {
          const result = await api<ProductList>(
            `/api/products?q=${encodeURIComponent(search.trim())}`,
          );
          setProducts(result.products ?? []);
        } catch {
          setProducts([]);
        } finally {
          setSearching(false);
        }
      })();
    }, 250);
    return () => window.clearTimeout(handle);
  }, [canIssue, search]);

  useEffect(() => {
    if (selectedProduct) {
      setIssuePrice(selectedProduct.sellPrice);
    }
  }, [selectedProduct]);

  async function submitIssue(event: React.FormEvent) {
    event.preventDefault();
    if (!ticketId || !canIssue || !selectedProductId) return;
    setIssuing(true);
    setIssueError(null);
    try {
      const payload: { productId: string; qty: string; unitPrice?: string } = {
        productId: selectedProductId,
        qty: issueQty.trim(),
      };
      const trimmedPrice = issuePrice.trim();
      if (trimmedPrice !== "") {
        payload.unitPrice = trimmedPrice;
      }
      const updated = await api<BillingSnapshot>(
        `/api/tickets/${ticketId}/parts`,
        {
          method: "POST",
          body: payload,
        } as unknown as RequestInit & { body?: unknown },
      );
      setBilling(updated);
      setSearch("");
      setProducts([]);
      setSelectedProductId("");
      setIssueQty("1.00");
      setIssuePrice("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setIssueError(body?.error?.message ?? "Could not issue part.");
    } finally {
      setIssuing(false);
    }
  }

  async function submitReturn(itemId: string) {
    if (!ticketId || !canIssue) return;
    const raw = (returnQtyByItem[itemId] ?? "1.00").trim();
    setReturningId(itemId);
    setReturnError(null);
    try {
      const updated = await api<BillingSnapshot>(
        `/api/tickets/${ticketId}/parts/return`,
        {
          method: "POST",
          body: { itemId, qty: raw },
        } as unknown as RequestInit & { body?: unknown },
      );
      setBilling(updated);
      setReturnQtyByItem((previous) => {
        const next = { ...previous };
        delete next[itemId];
        return next;
      });
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setReturnError(body?.error?.message ?? "Could not return part.");
    } finally {
      setReturningId(null);
    }
  }

  if (!ticketId) return null;

  return (
    <Card className="w-full max-w-full">
      <CardHeader>
        <CardTitle>Parts & stock</CardTitle>
        <CardDescription>Issue catalog items and return unused quantity.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading parts…</p>
        ) : error ? (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : (
          <>
            {partLines.length === 0 ? (
              <p className="text-muted-foreground text-sm">No parts issued on this ticket yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {partLines.map((item) => (
                  <li
                    key={item.id}
                    className="border-border flex flex-col gap-2 rounded-md border p-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium break-words">{item.description}</p>
                      <p className="text-muted-foreground">
                        {item.qty} × {formatBdt(item.unitPrice)} · {formatBdt(item.lineTotal)}
                      </p>
                    </div>
                    {canIssue ? (
                      <div className="flex flex-col gap-2 min-[390px]:flex-row min-[390px]:items-end">
                        <div className="flex flex-1 flex-col gap-1">
                          <Label htmlFor={`return-qty-${item.id}`}>Return qty</Label>
                          <Input
                            id={`return-qty-${item.id}`}
                            inputMode="decimal"
                            value={returnQtyByItem[item.id] ?? "1.00"}
                            onChange={(event) =>
                              setReturnQtyByItem((previous) => ({
                                ...previous,
                                [item.id]: event.target.value,
                              }))
                            }
                          />
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          className="w-full min-[390px]:w-auto"
                          disabled={returningId === item.id}
                          onClick={() => void submitReturn(item.id)}
                        >
                          {returningId === item.id ? "Returning…" : "Return to stock"}
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {returnError ? (
              <p className="text-destructive text-sm" role="alert">
                {returnError}
              </p>
            ) : null}

            {canIssue ? (
              <form
                className="flex flex-col gap-3 border-t pt-4"
                onSubmit={(event) => void submitIssue(event)}
              >
                <p className="text-sm font-medium">Issue from catalog</p>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="parts-search">Search product</Label>
                  <Input
                    id="parts-search"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setSelectedProductId("");
                    }}
                    placeholder="SKU or name"
                    autoComplete="off"
                  />
                  {searching ? (
                    <p className="text-muted-foreground text-xs">Searching…</p>
                  ) : null}
                  {products.length > 0 ? (
                    <ul className="border-border max-h-40 overflow-y-auto rounded-md border">
                      {products.map((product) => (
                        <li key={product.id}>
                          <button
                            type="button"
                            className={`hover:bg-muted w-full px-3 py-2 text-left text-sm ${
                              selectedProductId === product.id ? "bg-muted" : ""
                            }`}
                            onClick={() => setSelectedProductId(product.id)}
                          >
                            <span className="font-medium">{product.name}</span>
                            <span className="text-muted-foreground block text-xs">
                              {product.sku} · On hand {product.stockQty} · Sell{" "}
                              {formatBdt(product.sellPrice)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : search.trim() !== "" && !searching ? (
                    <p className="text-muted-foreground text-xs">No matching products.</p>
                  ) : null}
                </div>
                <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="parts-issue-qty">Qty</Label>
                    <Input
                      id="parts-issue-qty"
                      inputMode="decimal"
                      value={issueQty}
                      onChange={(event) => setIssueQty(event.target.value)}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="parts-issue-price">Unit price (optional)</Label>
                    <Input
                      id="parts-issue-price"
                      inputMode="decimal"
                      value={issuePrice}
                      onChange={(event) => setIssuePrice(event.target.value)}
                      placeholder={selectedProduct?.sellPrice ?? "Defaults to sell price"}
                    />
                  </div>
                </div>
                {issueError ? (
                  <p className="text-destructive text-sm" role="alert">
                    {issueError}
                  </p>
                ) : null}
                <Button
                  type="submit"
                  className="w-full min-[390px]:w-auto"
                  disabled={issuing || !selectedProductId}
                >
                  {issuing ? "Issuing…" : "Issue to ticket"}
                </Button>
              </form>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}