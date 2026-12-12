"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, type ApiErrorBody } from "@/lib/api";

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  sellPrice: string;
  stockQty: string;
  lowStockThreshold: string;
  isActive: boolean;
};

function bdt(amount: string): string {
  return `BDT ${amount}`;
}

export default function InventoryPage() {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canWrite = permissions.includes("product.write");

  const load = useCallback(async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const [catalog, session] = await Promise.all([
        api<{ products: ProductRow[] }>(
          `/api/products${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`,
        ),
        api<{ permissions: string[] }>("/api/auth/session"),
      ]);
      setProducts(catalog.products);
      setPermissions(session.permissions);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load inventory.");
      setProducts([]);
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

  const empty = !loading && products.length === 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Inventory</h1>
          <p className="text-muted-foreground text-sm">Products and on-hand stock.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/inventory/low-stock"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Low stock
          </Link>
          {canWrite ? (
            <Link href="/inventory/new" className={buttonVariants({ size: "sm" })}>
              New product
            </Link>
          ) : null}
        </div>
      </div>

      <Input
        aria-label="Search products"
        placeholder="SKU or name"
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
                ? "No products match this search."
                : "No products yet. Add the first SKU to the catalog."}
            </p>
            {canWrite ? (
              <Link href="/inventory/new" className={buttonVariants({ size: "sm" })}>
                Create product
              </Link>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {products.map((product) => (
            <li key={product.id}>
              <Link
                href={`/inventory/${product.id}`}
                className="block rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{product.name}</p>
                    <p className="text-muted-foreground text-sm">
                      {product.sku} · {product.category.replaceAll("_", " ")}
                      {!product.isActive ? " · Inactive" : ""}
                    </p>
                  </div>
                  <div className="text-sm sm:text-right">
                    <p>On hand: {product.stockQty}</p>
                    <p className="text-muted-foreground">Sell {bdt(product.sellPrice)}</p>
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