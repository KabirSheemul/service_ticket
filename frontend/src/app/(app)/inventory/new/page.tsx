"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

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
import { api, type ApiErrorBody } from "@/lib/api";

type Category =
  | "SPARE_PART"
  | "ACCESSORY"
  | "SOFTWARE_CREDIT"
  | "TOOL"
  | "OTHER";

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "SPARE_PART", label: "Spare part" },
  { value: "ACCESSORY", label: "Accessory" },
  { value: "SOFTWARE_CREDIT", label: "Software credit" },
  { value: "TOOL", label: "Tool" },
  { value: "OTHER", label: "Other" },
];

export default function NewProductPage() {
  const router = useRouter();
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("ACCESSORY");
  const [sellPrice, setSellPrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [lowStockThreshold, setLowStockThreshold] = useState("0.00");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await api<{ id: string }>("/api/products", {
        method: "POST",
        body: {
          sku,
          name,
          category,
          sellPrice,
          costPrice,
          lowStockThreshold,
        },
      } as unknown as Parameters<typeof api>[1]);
      router.push(`/inventory/${created.id}`);
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not create product.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New product</h1>
          <p className="text-muted-foreground text-sm">Add a SKU to the shop catalog.</p>
        </div>
        <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Product details</CardTitle>
          <CardDescription>Prices use BDT with two decimal places.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="sku">SKU</Label>
              <Input id="sku" value={sku} onChange={(e) => setSku(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="sellPrice">Sell price</Label>
                <Input
                  id="sellPrice"
                  inputMode="decimal"
                  value={sellPrice}
                  onChange={(e) => setSellPrice(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="costPrice">Cost price</Label>
                <Input
                  id="costPrice"
                  inputMode="decimal"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="threshold">Low-stock threshold</Label>
              <Input
                id="threshold"
                inputMode="decimal"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                required
              />
            </div>
            {error ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Create product"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}