"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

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

type CustomerDetail = {
  id: string;
  name: string;
  phonePrimary: string | null;
  phoneAlt: string | null;
  customerType: CustomerType;
  notes: string | null;
  dueBalance: string;
  tickets: {
    id: string;
    ticketNo: string;
    title: string;
    status: string;
    dueTotal: string;
    receivedAt: string;
  }[];
};

type SessionResponse = {
  permissions: string[];
};

type SearchHit = {
  id: string;
  name: string;
  phonePrimary: string | null;
};

export default function CustomerDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();

  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [phonePrimary, setPhonePrimary] = useState("");
  const [phoneAlt, setPhoneAlt] = useState("");
  const [customerType, setCustomerType] = useState<CustomerType>("WALK_IN");
  const [notes, setNotes] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeQuery, setMergeQuery] = useState("");
  const [mergeOptions, setMergeOptions] = useState<SearchHit[]>([]);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const canWrite = permissions.includes("customer.write");
  const canMerge = permissions.includes("customer.merge");

  const loadCustomer = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, session] = await Promise.all([
        api<CustomerDetail>(`/api/customers/${id}`),
        api<SessionResponse>("/api/auth/session"),
      ]);
      setCustomer(detail);
      setPermissions(session.permissions);
      setName(detail.name);
      setPhonePrimary(detail.phonePrimary ?? "");
      setPhoneAlt(detail.phoneAlt ?? "");
      setCustomerType(detail.customerType);
      setNotes(detail.notes ?? "");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load customer.");
      setCustomer(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadCustomer();
  }, [loadCustomer]);

  useEffect(() => {
    if (!mergeOpen) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const data = await api<{ customers: SearchHit[] }>(
            `/api/customers?q=${encodeURIComponent(mergeQuery)}`,
          );
          setMergeOptions(data.customers.filter((row) => row.id !== id));
        } catch {
          setMergeOptions([]);
        }
      })();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [id, mergeOpen, mergeQuery]);

  const ticketRows = useMemo(() => customer?.tickets ?? [], [customer]);

  async function onSaveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await api<CustomerDetail>(`/api/customers/${customer.id}`, {
        method: "PATCH",
        body: {
          name,
          phonePrimary,
          phoneAlt: phoneAlt || undefined,
          customerType,
          notes: notes || null,
        },
      } as unknown as Parameters<typeof api>[1]);
      setCustomer({ ...customer, ...updated, tickets: customer.tickets });
      setEditing(false);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setSaveError(body?.error?.message ?? "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function onMerge() {
    if (!customer || !mergeTargetId) return;
    setMerging(true);
    setMergeError(null);
    try {
      await api("/api/customers/merge", {
        method: "POST",
        body: { keepId: customer.id, dropId: mergeTargetId },
      } as unknown as Parameters<typeof api>[1]);
      setMergeOpen(false);
      void loadCustomer();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setMergeError(body?.error?.message ?? "Could not merge customers.");
    } finally {
      setMerging(false);
    }
  }

  async function onDelete() {
    if (!customer) return;
    setDeleting(true);
    try {
      await api(`/api/customers/${customer.id}/delete`, { method: "POST" });
      setDeleteOpen(false);
      router.push("/customers");
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not delete customer.");
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }

  if (!customer) {
    return (
      <section className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Customer</h1>
        <p className="text-destructive text-sm" role="alert">
          {error ?? "Customer not found."}
        </p>
        <Link href="/customers" className={buttonVariants({ variant: "outline" })}>
          Back to search
        </Link>
      </section>
    );
  }

  return (
    <section className="flex min-w-0 max-w-full flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{customer.name}</h1>
          <p className="text-muted-foreground text-sm">
            {customer.phonePrimary ?? "No phone"} · {customer.customerType}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/customers" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Back
          </Link>
          {canWrite ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditing((value) => !value)}
            >
              {editing ? "Cancel edit" : "Edit"}
            </Button>
          ) : null}
          {canMerge ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setMergeOpen(true)}>
                Merge into another
              </Button>
              <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                Delete
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {editing && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit customer</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={onSaveEdit}>
              <div className="space-y-2">
                <Label htmlFor="edit-name">Name</Label>
                <Input
                  id="edit-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-phone">Primary phone</Label>
                <Input
                  id="edit-phone"
                  value={phonePrimary}
                  onChange={(event) => setPhonePrimary(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-alt">Alternate phone</Label>
                <Input
                  id="edit-alt"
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
                <Label htmlFor="edit-notes">Notes</Label>
                <Textarea
                  id="edit-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={3}
                />
              </div>
              {saveError ? (
                <p className="text-destructive text-sm" role="alert">
                  {saveError}
                </p>
              ) : null}
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Overview</CardTitle>
            <CardDescription>Stored balance and notes for this shop.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Due balance: </span>
              <span className="font-medium tabular-nums">BDT {customer.dueBalance}</span>
            </p>
            {customer.notes ? (
              <p>
                <span className="text-muted-foreground">Notes: </span>
                {customer.notes}
              </p>
            ) : (
              <p className="text-muted-foreground">No notes yet.</p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recent tickets</CardTitle>
          <CardDescription>Latest jobs linked to this customer.</CardDescription>
        </CardHeader>
        <CardContent>
          {ticketRows.length === 0 ? (
            <p className="text-muted-foreground text-sm">No tickets yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {ticketRows.map((ticket) => (
                <li key={ticket.id} className="rounded-md border px-3 py-2 text-sm">
                  <p className="font-medium">
                    {ticket.ticketNo} · {ticket.title}
                  </p>
                  <p className="text-muted-foreground">
                    {ticket.status} · BDT {ticket.dueTotal} due
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Merge another customer here</DialogTitle>
            <DialogDescription>
              Tickets and payments move to {customer.name}. The other customer is soft-deleted.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              placeholder="Search customer to merge"
              value={mergeQuery}
              onChange={(event) => setMergeQuery(event.target.value)}
            />
            <div className="max-h-48 overflow-y-auto rounded-md border">
              {mergeOptions.length === 0 ? (
                <p className="text-muted-foreground p-3 text-sm">No matches.</p>
              ) : (
                <ul>
                  {mergeOptions.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        className={`w-full px-3 py-2 text-left text-sm hover:bg-muted ${
                          mergeTargetId === row.id ? "bg-muted" : ""
                        }`}
                        onClick={() => setMergeTargetId(row.id)}
                      >
                        {row.name}
                        {row.phonePrimary ? ` · ${row.phonePrimary}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {mergeError ? (
              <p className="text-destructive text-sm" role="alert">
                {mergeError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMergeOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!mergeTargetId || merging} onClick={() => void onMerge()}>
              {merging ? "Merging…" : "Merge"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete customer?</DialogTitle>
            <DialogDescription>
              This hides {customer.name} from search. Existing tickets stay on record.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={() => void onDelete()}>
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}