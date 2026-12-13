"use client";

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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, type ApiErrorBody } from "@/lib/api";

const TEMPLATE_OPTIONS = [
  { value: "received", label: "Received" },
  { value: "estimate", label: "Estimate" },
  { value: "ready", label: "Ready for pickup" },
  { value: "overdue", label: "Overdue" },
] as const;

type TemplateValue = (typeof TEMPLATE_OPTIONS)[number]["value"];

type WaResponse = {
  url: string | null;
  text: string;
  reason?: string;
};

export function WhatsAppActions() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [template, setTemplate] = useState<TemplateValue>("ready");
  const [payload, setPayload] = useState<WaResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!ticketId) return;
    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      const data = await api<WaResponse>(
        `/api/tickets/${ticketId}/whatsapp?template=${template}`,
      );
      setPayload(data);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load WhatsApp message.");
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [ticketId, template]);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyText() {
    if (!payload?.text) return;
    try {
      await navigator.clipboard.writeText(payload.text);
      setCopied(true);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  const canOpen = Boolean(payload?.url);

  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <CardTitle>WhatsApp</CardTitle>
        <CardDescription>Copy the message or open chat with the customer.</CardDescription>
      </CardHeader>
      <CardContent className="flex w-full flex-col gap-4">
        <div className="flex w-full flex-col gap-2">
          <Label htmlFor="wa-template">Template</Label>
          <Select
            value={template}
            onValueChange={(value) => setTemplate(value as TemplateValue)}
          >
            <SelectTrigger id="wa-template" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TEMPLATE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <p className="text-muted-foreground text-sm">Loading message…</p>
        ) : error ? (
          <p className="text-destructive text-sm break-words" role="alert">
            {error}
          </p>
        ) : payload ? (
          <>
            <p className="text-muted-foreground whitespace-pre-wrap break-words text-sm">
              {payload.text}
            </p>
            {payload.reason ? (
              <p className="text-muted-foreground text-sm break-words" role="status">
                {payload.reason}
              </p>
            ) : null}
            <div className="flex w-full flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => void copyText()}
                disabled={!payload.text}
              >
                {copied ? "Copied" : "Copy message"}
              </Button>
              {canOpen ? (
                <a
                  href={payload.url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ className: "w-full" })}
                >
                  Open WhatsApp
                </a>
              ) : (
                <Button type="button" className="w-full" disabled>
                  Open WhatsApp
                </Button>
              )}
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}