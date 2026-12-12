"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { IntakeExtras } from "@/features/tickets/intake-extras";
import { api, type ApiErrorBody } from "@/lib/api";

type TicketType =
  | "SERVICE_HARDWARE"
  | "SERVICE_SOFTWARE"
  | "SALE_PRODUCT"
  | "SALE_SOFTWARE";

type CustomerHit = { id: string; name: string; phonePrimary: string | null };
type ModelHit = {
  id: string;
  name: string;
  brandId: string;
  brandName: string;
};

export default function NewTicketPage() {
  const router = useRouter();
  const [customerQuery, setCustomerQuery] = useState("");
  const [customers, setCustomers] = useState<CustomerHit[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [ticketType, setTicketType] = useState<TicketType>("SERVICE_HARDWARE");
  const [title, setTitle] = useState("");
  const [brandId, setBrandId] = useState("");
  const [modelId, setModelId] = useState("");
  const [modelQuery, setModelQuery] = useState("");
  const [models, setModels] = useState<ModelHit[]>([]);
  const [promisedAt, setPromisedAt] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [imei1, setImei1] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  const searchModels = useCallback(async (q: string) => {
    try {
      const data = await api<{ models: ModelHit[] }>(
        `/api/catalog/models?q=${encodeURIComponent(q)}`,
      );
      setModels(data.models);
    } catch {
      setModels([]);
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
      void searchModels(modelQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [modelQuery, searchModels]);

  useEffect(() => {
    void searchModels("");
    void searchCustomers("");
  }, [searchCustomers, searchModels]);

  const needsDevice =
    ticketType === "SERVICE_HARDWARE" || ticketType === "SERVICE_SOFTWARE";

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customerId) {
      setError("Select a customer.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        customerId,
        ticketType,
        title,
        assignedToId: assignedToId.trim() || undefined,
      };
      if (needsDevice) {
        body.brandId = brandId;
        body.modelId = modelId;
        if (imei1.trim()) body.imei1 = imei1.trim();
      }
      if (promisedAt) {
        body.promisedAt = new Date(promisedAt).toISOString();
      }
      const created = await api<{ id: string }>("/api/tickets", {
        method: "POST",
        body,
      } as unknown as Parameters<typeof api>[1]);
      router.push(`/tickets/${created.id}`);
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not create ticket.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4 px-1">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New ticket</h1>
          <p className="text-muted-foreground text-sm">Intake for service or sale.</p>
        </div>
        <Link href="/tickets" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Customer &amp; job</CardTitle>
          <CardDescription>
            Search an existing customer or{" "}
            <Link href="/customers/new" className="text-primary underline-offset-4 hover:underline">
              create one
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="customer-search">Customer search</Label>
              <Input
                id="customer-search"
                placeholder="Phone or name"
                value={customerQuery}
                onChange={(event) => setCustomerQuery(event.target.value)}
              />
              <Select
                value={customerId}
                onValueChange={(value) => setCustomerId(value ?? "")}
              >
                <SelectTrigger className="w-full">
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
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="ticket-type">Type</Label>
              <Select
                value={ticketType}
                onValueChange={(value) => setTicketType(value as TicketType)}
              >
                <SelectTrigger id="ticket-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SERVICE_HARDWARE">Hardware service</SelectItem>
                  <SelectItem value="SERVICE_SOFTWARE">Software service</SelectItem>
                  <SelectItem value="SALE_PRODUCT">Product sale</SelectItem>
                  <SelectItem value="SALE_SOFTWARE">Software sale</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>

            {needsDevice ? (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="model-search">Device model</Label>
                  <Input
                    id="model-search"
                    placeholder="Search models"
                    value={modelQuery}
                    onChange={(event) => setModelQuery(event.target.value)}
                  />
                  <Select
                    value={modelId}
                    onValueChange={(value) => {
                      const id = value ?? "";
                      setModelId(id);
                      const model = models.find((row) => row.id === id);
                      if (model) setBrandId(model.brandId);
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select model" />
                    </SelectTrigger>
                    <SelectContent>
                      {models.map((model) => (
                        <SelectItem key={model.id} value={model.id}>
                          {model.brandName} {model.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="imei1">IMEI (optional)</Label>
                  <Input
                    id="imei1"
                    inputMode="numeric"
                    value={imei1}
                    onChange={(event) => setImei1(event.target.value)}
                  />
                </div>
              </>
            ) : null}

            <div className="flex flex-col gap-2">
              <Label htmlFor="promised">Promised by</Label>
              <Input
                id="promised"
                type="datetime-local"
                value={promisedAt}
                onChange={(event) => setPromisedAt(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="assignee">Technician user id</Label>
              <Input
                id="assignee"
                placeholder="UUID of active technician"
                value={assignedToId}
                onChange={(event) => setAssignedToId(event.target.value)}
              />
            </div>

            <IntakeExtras />

            {error ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Saving…" : "Create ticket"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}