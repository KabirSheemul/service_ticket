"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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

export const SOFTWARE_POLICY =
  "This shop does not change IMEI and does not process stolen devices.";

const SOFTWARE_SUBTYPES = [
  "BOOT",
  "FLASH",
  "FRP",
  "NETWORK_UNLOCK",
  "COUNTRY_UNLOCK",
  "OTHER",
] as const;

const SOFTWARE_OUTCOMES = ["SUCCESS", "FAIL", "PARTIAL"] as const;

type EstimateDecision = "APPROVED" | "REJECTED";

type ApprovalTicket = {
  id: string;
  ticketType: string;
  status: string;
  version: number;
  nextStatuses: string[];
  estimateDecision?: string | null;
  estimateDecisionNote?: string | null;
  softwareSubtype?: string | null;
  softwareTool?: string | null;
  softwareVersionNotes?: string | null;
  softwareOutcome?: string | null;
  softwareLegalAck?: boolean;
};

export function canMarkSoftwareSuccess(ack: boolean): boolean {
  return ack;
}

export function showsSoftwareForm(ticketType: string): boolean {
  return ticketType === "SERVICE_SOFTWARE";
}

export function canRequestApproval(nextStatuses: string[]): boolean {
  return nextStatuses.includes("WAITING_APPROVAL");
}

export function approvalPayload(input: {
  decision: EstimateDecision;
  reason: string;
  version: number;
}): {
  status: { to: string; note: string; version: number };
  patch: {
    estimateDecision: EstimateDecision;
    estimateDecisionNote: string;
    version: number;
  };
} | null {
  const note = input.reason.trim();
  if (input.decision === "REJECTED" && note === "") {
    return null;
  }
  const to = input.decision === "APPROVED" ? "IN_PROGRESS" : "DIAGNOSING";
  return {
    status: { to, note, version: input.version },
    patch: {
      estimateDecision: input.decision,
      estimateDecisionNote: note,
      version: input.version,
    },
  };
}

function apiMessage(err: unknown, fallback: string): string {
  return err && typeof err === "object" && "error" in err
    ? (err as ApiErrorBody).error.message
    : fallback;
}

export function ApprovalSoftware() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [ticket, setTicket] = useState<ApprovalTicket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [approvalNote, setApprovalNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [subtype, setSubtype] = useState<string>("");
  const [tool, setTool] = useState("");
  const [versionNotes, setVersionNotes] = useState("");
  const [outcome, setOutcome] = useState<string>("");
  const [legalAck, setLegalAck] = useState(false);
  const [softwareError, setSoftwareError] = useState<string | null>(null);
  const [savingSoftware, setSavingSoftware] = useState(false);

  const load = useCallback(async () => {
    if (!ticketId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api<ApprovalTicket>(`/api/tickets/${ticketId}`);
      setTicket(data);
      setSubtype(data.softwareSubtype ?? "");
      setTool(data.softwareTool ?? "");
      setVersionNotes(data.softwareVersionNotes ?? "");
      setOutcome(data.softwareOutcome ?? "");
      setLegalAck(Boolean(data.softwareLegalAck));
    } catch (err) {
      setError(apiMessage(err, "Could not load approval panel"));
      setTicket(null);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function requestApproval() {
    if (!ticket) return;
    setBusy("request");
    setActionError(null);
    try {
      const updated = await api<ApprovalTicket>(
        `/api/tickets/${ticket.id}/status`,
        {
          method: "POST",
          body: { to: "WAITING_APPROVAL", version: ticket.version },
        } as unknown as Parameters<typeof api>[1],
      );
      setTicket(updated);
      setApprovalNote("");
      setRejectReason("");
    } catch (err) {
      setActionError(apiMessage(err, "Could not request approval"));
    } finally {
      setBusy(null);
    }
  }

  async function applyDecision(decision: EstimateDecision, reason: string) {
    if (!ticket) return;
    const payload = approvalPayload({
      decision,
      reason,
      version: ticket.version,
    });
    if (!payload) {
      setActionError("A reason is required to reject the estimate.");
      return;
    }
    setBusy(decision);
    setActionError(null);
    try {
      const afterStatus = await api<ApprovalTicket>(
        `/api/tickets/${ticket.id}/status`,
        {
          method: "POST",
          body: payload.status,
        } as unknown as Parameters<typeof api>[1],
      );
      const updated = await api<ApprovalTicket>(`/api/tickets/${ticket.id}`, {
        method: "PATCH",
        body: {
          estimateDecision: payload.patch.estimateDecision,
          estimateDecisionNote: payload.patch.estimateDecisionNote,
          version: afterStatus.version,
        },
      } as unknown as Parameters<typeof api>[1]);
      setTicket(updated);
      setApprovalNote("");
      setRejectReason("");
    } catch (err) {
      setActionError(apiMessage(err, "Could not record decision"));
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function saveSoftware() {
    if (!ticket) return;
    if (outcome === "SUCCESS" && !canMarkSoftwareSuccess(legalAck)) {
      setSoftwareError(
        "Acknowledge the shop policy before saving a success outcome.",
      );
      return;
    }
    setSavingSoftware(true);
    setSoftwareError(null);
    try {
      const updated = await api<ApprovalTicket>(`/api/tickets/${ticket.id}`, {
        method: "PATCH",
        body: {
          version: ticket.version,
          softwareSubtype: subtype || null,
          softwareTool: tool.trim() || null,
          softwareVersionNotes: versionNotes.trim() || null,
          softwareOutcome: outcome || null,
          softwareLegalAck: legalAck,
        },
      } as unknown as Parameters<typeof api>[1]);
      setTicket(updated);
      setSubtype(updated.softwareSubtype ?? "");
      setTool(updated.softwareTool ?? "");
      setVersionNotes(updated.softwareVersionNotes ?? "");
      setOutcome(updated.softwareOutcome ?? "");
      setLegalAck(Boolean(updated.softwareLegalAck));
    } catch (err) {
      setSoftwareError(apiMessage(err, "Could not save software fields"));
    } finally {
      setSavingSoftware(false);
    }
  }

  if (!ticketId) return null;
  if (loading) {
    return <p className="text-muted-foreground text-sm">Loading approval…</p>;
  }
  if (error) {
    return <p className="text-destructive text-sm">{error}</p>;
  }
  if (!ticket) return null;

  const showSoftware = showsSoftwareForm(ticket.ticketType);
  const showRequest = canRequestApproval(ticket.nextStatuses);
  const awaitingApproval = ticket.status === "WAITING_APPROVAL";

  return (
    <div className="flex w-full max-w-[390px] flex-col gap-3">
      <Card>
        <CardHeader>
          <CardTitle>Estimate approval</CardTitle>
          <CardDescription>
            Send the ticket for customer approval and record the decision.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {ticket.estimateDecision ? (
            <p className="text-sm">
              Last decision:{" "}
              <span className="font-medium">{ticket.estimateDecision}</span>
              {ticket.estimateDecisionNote
                ? ` — ${ticket.estimateDecisionNote}`
                : null}
            </p>
          ) : null}

          {showRequest ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void requestApproval()}
            >
              {busy === "request" ? "Requesting…" : "Request approval"}
            </Button>
          ) : null}

          {awaitingApproval ? (
            <div className="flex flex-col gap-3 border-t pt-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="approval-note">Approval note</Label>
                <Textarea
                  id="approval-note"
                  value={approvalNote}
                  onChange={(event) => setApprovalNote(event.target.value)}
                  placeholder="Optional note for approval"
                  rows={2}
                />
                <Button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void applyDecision("APPROVED", approvalNote)}
                >
                  {busy === "APPROVED" ? "Approving…" : "Approve estimate"}
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="reject-reason">Rejection reason</Label>
                <Textarea
                  id="reject-reason"
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  placeholder="Required when rejecting"
                  rows={2}
                />
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy !== null}
                  onClick={() => void applyDecision("REJECTED", rejectReason)}
                >
                  {busy === "REJECTED" ? "Rejecting…" : "Reject estimate"}
                </Button>
              </div>
            </div>
          ) : null}

          {actionError ? (
            <p className="text-destructive text-sm">{actionError}</p>
          ) : null}
        </CardContent>
      </Card>

      {showSoftware ? (
        <Card>
          <CardHeader>
            <CardTitle>Software job</CardTitle>
            <CardDescription>{SOFTWARE_POLICY}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Label>Subtype</Label>
              <Select
                value={subtype}
                onValueChange={(value) => setSubtype(value ?? "")}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select subtype" />
                </SelectTrigger>
                <SelectContent>
                  {SOFTWARE_SUBTYPES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value.replace(/_/g, " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="software-tool">Tool</Label>
              <Input
                id="software-tool"
                value={tool}
                onChange={(event) => setTool(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="software-version-notes">Version notes</Label>
              <Textarea
                id="software-version-notes"
                value={versionNotes}
                onChange={(event) => setVersionNotes(event.target.value)}
                rows={2}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Outcome</Label>
              <Select
                value={outcome}
                onValueChange={(value) => setOutcome(value ?? "")}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select outcome" />
                </SelectTrigger>
                <SelectContent>
                  {SOFTWARE_OUTCOMES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="software-legal-ack"
                checked={legalAck}
                onCheckedChange={(checked) =>
                  setLegalAck(checked === true)
                }
              />
              <Label htmlFor="software-legal-ack" className="leading-snug">
                Customer acknowledged the shop&apos;s legal software-service
                policy
              </Label>
            </div>
            <Button
              type="button"
              disabled={savingSoftware}
              onClick={() => void saveSoftware()}
            >
              {savingSoftware ? "Saving…" : "Save software fields"}
            </Button>
            {softwareError ? (
              <p className="text-destructive text-sm">{softwareError}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}