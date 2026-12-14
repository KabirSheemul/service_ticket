"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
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
import { ApprovalSoftware } from "@/features/tickets/approval-software";
import { Attachments } from "@/features/tickets/attachments";
import { BillingTab } from "@/features/tickets/billing-tab";
import { PartsTab } from "@/features/tickets/parts-tab";
import { PaymentsPanel } from "@/features/tickets/payments-panel";
import { PrintMenu } from "@/features/tickets/print-menu";
import { TagsComments } from "@/features/tickets/tags-comments";
import { Timeline } from "@/features/tickets/timeline";
import { WhatsAppActions } from "@/features/tickets/whatsapp-actions";
import { api, type ApiErrorBody } from "@/lib/api";

type TicketDetail = {
  id: string;
  ticketNo: string;
  claimCode: string;
  status: string;
  title: string;
  version: number;
  customerName: string;
  assigneeName: string | null;
  promisedAt: string | null;
  dueTotal: string;
  nextStatuses: string[];
};

export default function TicketDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";

  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api<TicketDetail>(`/api/tickets/${id}`);
      setTicket(data);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load ticket.");
      setTicket(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function moveStatus(to: string) {
    if (!ticket) return;
    setMoving(to);
    setStatusError(null);
    try {
      const note = to === "CANCELLED" ? cancelReason : to;
      const updated = await api<TicketDetail>(`/api/tickets/${ticket.id}/status`, {
        method: "POST",
        body: { to, version: ticket.version, note },
      } as unknown as Parameters<typeof api>[1]);
      setTicket(updated);
      setCancelReason("");
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setStatusError(body?.error?.message ?? "Status change failed.");
    } finally {
      setMoving(null);
    }
  }

  if (loading) {
    return <p className="text-muted-foreground px-1 text-sm">Loading ticket…</p>;
  }

  if (error || !ticket) {
    return (
      <section className="mx-auto max-w-lg px-1">
        <p className="text-destructive text-sm" role="alert">
          {error ?? "Ticket not found."}
        </p>
        <Link href="/tickets" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-4" })}>
          Back to tickets
        </Link>
      </section>
    );
  }

  const promisedLabel = ticket.promisedAt
    ? new Date(ticket.promisedAt).toLocaleString()
    : "—";

  return (
    <section className="mx-auto flex min-w-0 max-w-lg flex-col gap-4 px-1">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{ticket.ticketNo}</h1>
          <p className="text-muted-foreground text-sm">
            Claim {ticket.claimCode} · {ticket.status}
          </p>
        </div>
        <Link href="/tickets" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{ticket.title}</CardTitle>
          <CardDescription>Customer {ticket.customerName}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p>
            <span className="text-muted-foreground">Assignee:</span>{" "}
            {ticket.assigneeName ?? "Unassigned"}
          </p>
          <p>
            <span className="text-muted-foreground">Promised:</span> {promisedLabel}
          </p>
          <p>
            <span className="text-muted-foreground">Due:</span> BDT {ticket.dueTotal}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Next status</CardTitle>
          <CardDescription>Only legal transitions are shown.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {ticket.nextStatuses.includes("CANCELLED") ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="cancel-reason">Cancel reason</Label>
              <Input
                id="cancel-reason"
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Required to cancel"
              />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {ticket.nextStatuses.map((status) => (
              <Button
                key={status}
                type="button"
                size="sm"
                variant={status === "CANCELLED" ? "destructive" : "secondary"}
                disabled={moving !== null}
                onClick={() => void moveStatus(status)}
              >
                {moving === status ? "…" : status.replaceAll("_", " ")}
              </Button>
            ))}
          </div>
          {statusError ? (
            <p className="text-destructive text-sm" role="alert">
              {statusError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <TagsComments />
      <Attachments />
      <ApprovalSoftware />
      <BillingTab />
      <PaymentsPanel />
      <PartsTab />
      <Timeline />
      <WhatsAppActions />
      <PrintMenu />
    </section>
  );
}