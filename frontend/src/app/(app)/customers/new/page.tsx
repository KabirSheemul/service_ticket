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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

type CustomerType = "WALK_IN" | "VENDOR" | "CORPORATE";

type CustomerResponse = {
  id: string;
  warning?: string;
};

export default function NewCustomerPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phonePrimary, setPhonePrimary] = useState("");
  const [phoneAlt, setPhoneAlt] = useState("");
  const [customerType, setCustomerType] = useState<CustomerType>("WALK_IN");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);

  async function save(rejectDuplicatePhone: boolean) {
    setSubmitting(true);
    setError(null);
    try {
      const created = await api<CustomerResponse>("/api/customers", {
        method: "POST",
        body: {
          name,
          phonePrimary,
          phoneAlt: phoneAlt || undefined,
          customerType,
          notes: notes || undefined,
          rejectDuplicatePhone,
        },
      } as unknown as Parameters<typeof api>[1]);
      setDuplicateOpen(false);
      router.push(`/customers/${created.id}`);
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      if (body?.error?.code === "CONFLICT" && rejectDuplicatePhone) {
        setDuplicateOpen(true);
        return;
      }
      setError(body?.error?.message ?? "Could not create customer.");
    } finally {
      setSubmitting(false);
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(true);
  }

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New customer</h1>
          <p className="text-muted-foreground text-sm">Add a walk-in, vendor, or corporate contact.</p>
        </div>
        <Link href="/customers" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Customer details</CardTitle>
          <CardDescription>Phone can be optional when the shop allows walk-ins without one.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone-primary">Primary phone</Label>
              <Input
                id="phone-primary"
                value={phonePrimary}
                onChange={(event) => setPhonePrimary(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone-alt">Alternate phone</Label>
              <Input
                id="phone-alt"
                value={phoneAlt}
                onChange={(event) => setPhoneAlt(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Type</Label>
              <Select
                value={customerType}
                onValueChange={(value) => setCustomerType(value as CustomerType)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WALK_IN">Walk-in</SelectItem>
                  <SelectItem value="VENDOR">Vendor</SelectItem>
                  <SelectItem value="CORPORATE">Corporate</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
              />
            </div>
            {error ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save customer"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Dialog open={duplicateOpen} onOpenChange={setDuplicateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Phone already exists</DialogTitle>
            <DialogDescription>
              Another customer in this shop already uses this primary phone. Save anyway?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setDuplicateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void save(false)}>
              Save anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}