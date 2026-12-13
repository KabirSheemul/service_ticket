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
import {
  QUICK_SALE_HREF,
  buildSalePlan,
  invoiceHref,
  ticketHref,
  walkInCustomerBody,
  type SaleTicketType,
} from "@/features/tickets/quick-sale";
import { api, type ApiErrorBody } from "@/lib/api";

type CustomerHit = { id: string; name: string; phonePrimary: string | null };
type ProductRow = {
  id: string;
  sku: string;
  name: string;
  sellPrice: string;
};

type CartLine = {
  productId: string;
  sku: string;
  name: string;
  qty: string;
};

type TicketSummary = {
  id: string;
  ticketNo: string;
  dueTotal: string;
};

function formatDue(value: string): string {
  const trimmed = value.trim();
  return `BDT ${trimmed || "0.00"}`;
}

export default function QuickSalePage() {
  const [customerQuery, setCustomerQuery] = useState("");
  const [customers, setCustomers] = useState<CustomerHit[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [ticketType, setTicketType] = useState<SaleTicketType>("SALE_PRODUCT");
  const [productQuery, setProductQuery] = useState("");
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [cashAmount, setCashAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [walkInBusy, setWalkInBusy] = useState(false);
  const [completed, setCompleted] = useState<TicketSummary | null>(null);

  const searchCustomers = useCallback(async (q: string) => {
    try {
      const data = await api<{ customers: CustomerHit[] }>(
        `/api/customers?q=${encodeURIComponent(q)}`,
      );
      setCustomers(data.customers);
    } catch {
      setCustomers([]);
    }
  }, []);

  const searchProducts = useCallback(async (q: string) => {
    try {
      const data = await api<{ products: ProductRow[] }>(
        `/api/products?q=${encodeURIComponent(q)}`,
      );
      setProducts(data.products ?? []);
    } catch {
      setProducts([]);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void searchCustomers(customerQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [customerQuery, searchCustomers]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void searchProducts(productQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [productQuery, searchProducts]);

  useEffect(() => {
    void searchCustomers("");
    void searchProducts("");
  }, [searchCustomers, searchProducts]);

  function addProduct(product: ProductRow) {
    setLines((previous) => {
      const existing = previous.find((row) => row.productId === product.id);
      if (existing) {
        return previous.map((row) =>
          row.productId === product.id ? { ...row, qty: "1.00" } : row,
        );
      }
      return [
        ...previous,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          qty: "1.00",
        },
      ];
    });
    setProductQuery("");
    setProducts([]);
  }

  function removeLine(productId: string) {
    setLines((previous) => previous.filter((row) => row.productId !== productId));
  }

  async function createWalkIn() {
    setWalkInBusy(true);
    setError(null);
    try {
      const created = await api<{ id: string }>("/api/customers", {
        method: "POST",
        body: walkInCustomerBody(),
      } as unknown as Parameters<typeof api>[1]);
      setCustomerId(created.id);
      setCustomerQuery("Walk-in");
      void searchCustomers("Walk-in");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not create walk-in customer.");
    } finally {
      setWalkInBusy(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customerId) {
      setError("Select or create a customer.");
      return;
    }
    if (lines.length === 0) {
      setError("Add at least one product.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setCompleted(null);

    const plan = buildSalePlan({
      customerId,
      ticketType,
      lines: lines.map((line) => ({ productId: line.productId, qty: line.qty })),
      paymentAmount: cashAmount,
    });

    try {
      let ticketId = "";
      for (const step of plan) {
        const path =
          ticketId && step.path.includes(":id")
            ? step.path.replace(":id", ticketId)
            : step.path;
        const result = await api<{ id?: string }>(path, {
          method: step.method,
          body: step.body,
        } as unknown as Parameters<typeof api>[1]);
        if (path === "/api/tickets" && result.id) {
          ticketId = result.id;
        }
      }
      if (!ticketId) {
        setError("Ticket was not created.");
        return;
      }
      const ticket = await api<TicketSummary>(`/api/tickets/${ticketId}`);
      setCompleted({
        id: ticket.id,
        ticketNo: ticket.ticketNo,
        dueTotal: ticket.dueTotal,
      });
      setLines([]);
      setCashAmount("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Sale could not be completed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4 px-1">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Counter sale</h1>
          <p className="text-muted-foreground text-sm">
            Accessory or software credit without a repair device.
          </p>
          <Link
            href={QUICK_SALE_HREF}
            className="text-primary mt-1 inline-block text-sm underline-offset-4 hover:underline"
          >
            Quick sale
          </Link>
        </div>
        <Link href="/tickets" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      {completed ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sale recorded</CardTitle>
            <CardDescription>Ticket {completed.ticketNo}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-lg font-semibold">Due {formatDue(completed.dueTotal)}</p>
            <div className="flex flex-col gap-2">
              <Link
                href={ticketHref(completed.id)}
                className={buttonVariants({ variant: "default", className: "w-full" })}
              >
                Open ticket
              </Link>
              <Link
                href={invoiceHref(completed.id)}
                className={buttonVariants({ variant: "outline", className: "w-full" })}
              >
                Print invoice
              </Link>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => setCompleted(null)}
            >
              New sale
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Customer &amp; SKUs</CardTitle>
            <CardDescription>Search, walk-in, add products, take cash.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)}>
              <div className="flex flex-col gap-2">
                <Label htmlFor="customer-search">Customer search</Label>
                <Input
                  id="customer-search"
                  className="h-12 w-full text-base"
                  placeholder="Phone or name"
                  value={customerQuery}
                  onChange={(event) => setCustomerQuery(event.target.value)}
                />
                <Select
                  value={customerId}
                  onValueChange={(value) => setCustomerId(value ?? "")}
                >
                  <SelectTrigger className="h-12 w-full text-base">
                    <SelectValue placeholder="Select customer" />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id}>
                        {customer.name}
                        {customer.phonePrimary ? ` · ${customer.phonePrimary}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 w-full text-base"
                  disabled={walkInBusy}
                  onClick={() => void createWalkIn()}
                >
                  {walkInBusy ? "Creating…" : "Walk-in"}
                </Button>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="sale-type">Sale type</Label>
                <Select
                  value={ticketType}
                  onValueChange={(value) => setTicketType(value as SaleTicketType)}
                >
                  <SelectTrigger id="sale-type" className="h-12 w-full text-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SALE_PRODUCT">Product sale</SelectItem>
                    <SelectItem value="SALE_SOFTWARE">Software sale</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="product-search">Product search</Label>
                <Input
                  id="product-search"
                  className="h-12 w-full text-base"
                  placeholder="SKU or name"
                  value={productQuery}
                  onChange={(event) => setProductQuery(event.target.value)}
                />
                {products.length > 0 ? (
                  <ul className="border-border divide-y rounded-md border">
                    {products.map((product) => (
                      <li key={product.id} className="flex items-center justify-between gap-2 p-2">
                        <span className="text-sm">
                          {product.sku} · {product.name} · BDT {product.sellPrice}
                        </span>
                        <Button
                          type="button"
                          className="h-12 shrink-0 text-base"
                          onClick={() => addProduct(product)}
                        >
                          Add
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              {lines.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <Label>Lines</Label>
                  <ul className="border-border divide-y rounded-md border text-sm">
                    {lines.map((line) => (
                      <li
                        key={line.productId}
                        className="flex items-center justify-between gap-2 p-2"
                      >
                        <span>
                          {line.sku} · {line.name} × {line.qty}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeLine(line.productId)}
                        >
                          Remove
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <Label htmlFor="cash-amount">Cash received (optional)</Label>
                <Input
                  id="cash-amount"
                  className="h-12 w-full text-base"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={cashAmount}
                  onChange={(event) => setCashAmount(event.target.value)}
                />
              </div>

              {error ? (
                <p className="text-destructive text-sm" role="alert">
                  {error}
                </p>
              ) : null}

              <Button
                type="submit"
                disabled={submitting}
                className="h-12 w-full text-base"
              >
                {submitting ? "Completing sale…" : "Complete sale"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </section>
  );
}