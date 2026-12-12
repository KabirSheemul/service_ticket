"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, type ApiErrorBody } from "@/lib/api";

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  stockQty: string;
  lowStockThreshold: string;
  sellPrice: string;
};

function bdt(amount: string): string {
  return `BDT ${amount}`;
}

export default function LowStockPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ products: ProductRow[] }>("/api/products/low-stock");
      setProducts(data.products);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load low-stock list.");
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const empty = !loading && products.length === 0;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Low stock</h1>
          <p className="text-muted-foreground text-sm">
            Active products at or below their threshold.
          </p>
        </div>
        <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Catalog
        </Link>
      </div>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : empty ? (
        <Card>
          <CardContent className="py-8">
            <p className="text-muted-foreground text-sm">Nothing is below threshold right now.</p>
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
                  <div>
                    <p className="font-medium">{product.name}</p>
                    <p className="text-muted-foreground text-sm">{product.sku}</p>
                  </div>
                  <div className="text-sm sm:text-right">
                    <p>
                      On hand {product.stockQty} / threshold {product.lowStockThreshold}
                    </p>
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