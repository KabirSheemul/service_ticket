"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

type ProductDetail = {
  id: string;
  sku: string;
  name: string;
  category: string;
  sellPrice: string;
  costPrice?: string;
  stockQty: string;
  lowStockThreshold: string;
  isActive: boolean;
};

function bdt(amount: string): string {
  return `BDT ${amount}`;
}

export default function ProductDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [qtyDelta, setQtyDelta] = useState("");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const canViewCost = permissions.includes("product.view_cost");
  const canAdjust = permissions.includes("stock.adjust");
  const canWrite = permissions.includes("product.write");

  const loadProduct = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, session] = await Promise.all([
        api<ProductDetail>(`/api/products/${id}`),
        api<{ permissions: string[] }>("/api/auth/session"),
      ]);
      setProduct(detail);
      setPermissions(session.permissions);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load product.");
      setProduct(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadProduct();
  }, [loadProduct]);

  async function onAdjust(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdjusting(true);
    setAdjustError(null);
    try {
      const updated = await api<ProductDetail>(`/api/products/${id}/adjust`, {
        method: "POST",
        body: { qtyDelta, note: adjustNote },
      } as unknown as Parameters<typeof api>[1]);
      setProduct(updated);
      setAdjustOpen(false);
      setQtyDelta("");
      setAdjustNote("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setAdjustError(body?.error?.message ?? "Adjustment failed.");
    } finally {
      setAdjusting(false);
    }
  }

  async function onDelete() {
    setDeleting(true);
    try {
      await api(`/api/products/${id}`, {
        method: "PATCH",
        body: { deleted: true },
      } as unknown as Parameters<typeof api>[1]);
      setDeleteOpen(false);
      router.push("/inventory");
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not remove product.");
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }

  if (!product) {
    return (
      <section className="flex flex-col gap-3">
        <p className="text-destructive text-sm" role="alert">
          {error ?? "Product not found."}
        </p>
        <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to catalog
        </Link>
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{product.name}</h1>
          <p className="text-muted-foreground text-sm">
            {product.sku} · {product.category.replaceAll("_", " ")}
          </p>
        </div>
        <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Stock and pricing</CardTitle>
          <CardDescription>On-hand quantity and list prices.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">On hand</span>
            <span className="font-medium">{product.stockQty}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Low-stock threshold</span>
            <span>{product.lowStockThreshold}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Sell price</span>
            <span>{bdt(product.sellPrice)}</span>
          </div>
          {canViewCost && product.costPrice !== undefined ? (
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Cost price</span>
              <span>{bdt(product.costPrice)}</span>
            </div>
          ) : null}
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Status</span>
            <span>{product.isActive ? "Active" : "Inactive"}</span>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {canAdjust ? (
          <Button type="button" variant="secondary" onClick={() => setAdjustOpen(true)}>
            Adjust stock
          </Button>
        ) : null}
        {permissions.includes("stock.purchase") ? (
          <Link href="/inventory/suppliers" className={buttonVariants({ variant: "secondary" })}>
            Purchase stock
          </Link>
        ) : null}
        {canWrite ? (
          <Button type="button" variant="destructive" onClick={() => setDeleteOpen(true)}>
            Remove from catalog
          </Button>
        ) : null}
      </div>

      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust stock</DialogTitle>
            <DialogDescription>
              Enter a positive or negative quantity change. A note is required.
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={onAdjust}>
            <div className="space-y-2">
              <Label htmlFor="qtyDelta">Quantity change</Label>
              <Input
                id="qtyDelta"
                inputMode="decimal"
                value={qtyDelta}
                onChange={(e) => setQtyDelta(e.target.value)}
                placeholder="e.g. -1.00 or 5.00"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="adjustNote">Note</Label>
              <Textarea
                id="adjustNote"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                required
              />
            </div>
            {adjustError ? (
              <p className="text-destructive text-sm" role="alert">
                {adjustError}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="submit" disabled={adjusting}>
                {adjusting ? "Saving…" : "Save adjustment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove product?</DialogTitle>
            <DialogDescription>
              This hides the SKU from the catalog. Stock history is kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={deleting} onClick={() => void onDelete()}>
              {deleting ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}