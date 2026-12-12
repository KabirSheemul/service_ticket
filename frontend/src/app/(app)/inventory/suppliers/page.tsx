"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

type SupplierRow = { id: string; name: string };
type ProductRow = { id: string; sku: string; name: string; costPrice?: string };

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [supplierName, setSupplierName] = useState("");
  const [creatingSupplier, setCreatingSupplier] = useState(false);
  const [supplierError, setSupplierError] = useState<string | null>(null);

  const [purchaseSupplierId, setPurchaseSupplierId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [purchaseNote, setPurchaseNote] = useState("");
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [purchaseSuccess, setPurchaseSuccess] = useState<string | null>(null);

  const canWrite = permissions.includes("product.write");
  const canPurchase = permissions.includes("stock.purchase");
  const canViewCost = permissions.includes("product.view_cost");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [supplierData, productData, session] = await Promise.all([
        api<{ suppliers: SupplierRow[] }>("/api/suppliers"),
        api<{ products: ProductRow[] }>("/api/products"),
        api<{ permissions: string[] }>("/api/auth/session"),
      ]);
      setSuppliers(supplierData.suppliers);
      setProducts(productData.products);
      setPermissions(session.permissions);
      setPurchaseSupplierId((prev) => prev || supplierData.suppliers[0]?.id || "");
      setProductId((prev) => {
        if (prev) return prev;
        const first = productData.products[0];
        if (first?.costPrice && session.permissions.includes("product.view_cost")) {
          setUnitCost(first.costPrice);
        }
        return first?.id ?? "";
      });
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load suppliers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const selected = products.find((row) => row.id === productId);
    if (selected && canViewCost && selected.costPrice && unitCost === "") {
      setUnitCost(selected.costPrice);
    }
  }, [canViewCost, productId, products, unitCost]);

  async function onCreateSupplier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingSupplier(true);
    setSupplierError(null);
    try {
      const created = await api<SupplierRow>("/api/suppliers", {
        method: "POST",
        body: { name: supplierName },
      } as unknown as Parameters<typeof api>[1]);
      setSuppliers((rows) => [...rows, created].sort((a, b) => a.name.localeCompare(b.name)));
      setPurchaseSupplierId(created.id);
      setSupplierName("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setSupplierError(body?.error?.message ?? "Could not create supplier.");
    } finally {
      setCreatingSupplier(false);
    }
  }

  async function onPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!purchaseSupplierId) return;
    setPurchasing(true);
    setPurchaseError(null);
    setPurchaseSuccess(null);
    try {
      await api(`/api/suppliers/${purchaseSupplierId}/purchases`, {
        method: "POST",
        body: {
          note: purchaseNote,
          lines: [{ productId, qty, unitCost }],
        },
      } as unknown as Parameters<typeof api>[1]);
      setPurchaseSuccess("Purchase recorded. Stock quantities were updated.");
      setQty("");
      setPurchaseNote("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setPurchaseError(body?.error?.message ?? "Purchase failed.");
    } finally {
      setPurchasing(false);
    }
  }

  if (loading) {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Suppliers</h1>
          <p className="text-muted-foreground text-sm">Record purchase-in stock against a vendor.</p>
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

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>New supplier</CardTitle>
            <CardDescription>Add a vendor you buy parts from.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-3" onSubmit={onCreateSupplier}>
              <div className="space-y-2">
                <Label htmlFor="supplierName">Name</Label>
                <Input
                  id="supplierName"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  required
                />
              </div>
              {supplierError ? (
                <p className="text-destructive text-sm" role="alert">
                  {supplierError}
                </p>
              ) : null}
              <Button type="submit" disabled={creatingSupplier}>
                {creatingSupplier ? "Saving…" : "Add supplier"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {canPurchase ? (
        <Card>
          <CardHeader>
            <CardTitle>Purchase in</CardTitle>
            <CardDescription>Increase on-hand stock with a required note.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={onPurchase}>
              <div className="space-y-2">
                <Label>Supplier</Label>
                <Select
                  value={purchaseSupplierId}
                  onValueChange={(value) => {
                    if (value) setPurchaseSupplierId(value);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((supplier) => (
                      <SelectItem key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Product</Label>
                <Select
                  value={productId}
                  onValueChange={(value) => {
                    if (!value) return;
                    setProductId(value);
                    const row = products.find((p) => p.id === value);
                    if (row?.costPrice) setUnitCost(row.costPrice);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select product" />
                  </SelectTrigger>
                  <SelectContent>
                    {products.map((product) => (
                      <SelectItem key={product.id} value={product.id}>
                        {product.sku} — {product.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="qty">Quantity</Label>
                  <Input
                    id="qty"
                    inputMode="decimal"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="unitCost">Unit cost (BDT)</Label>
                  <Input
                    id="unitCost"
                    inputMode="decimal"
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchaseNote">Note</Label>
                <Textarea
                  id="purchaseNote"
                  value={purchaseNote}
                  onChange={(e) => setPurchaseNote(e.target.value)}
                  required
                />
              </div>
              {purchaseError ? (
                <p className="text-destructive text-sm" role="alert">
                  {purchaseError}
                </p>
              ) : null}
              {purchaseSuccess ? (
                <p className="text-muted-foreground text-sm">{purchaseSuccess}</p>
              ) : null}
              <Button type="submit" disabled={purchasing || suppliers.length === 0}>
                {purchasing ? "Saving…" : "Record purchase"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-8">
            <p className="text-muted-foreground text-sm">
              You do not have permission to record purchases.
            </p>
          </CardContent>
        </Card>
      )}
    </section>
  );
}