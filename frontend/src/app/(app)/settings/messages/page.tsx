"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

type MessageTemplates = {
  received: string;
  estimate: string;
  ready: string;
  overdue: string;
};

const FIELDS: { key: keyof MessageTemplates; label: string; hint: string }[] = [
  {
    key: "received",
    label: "Received",
    hint: "Sent when a device is checked in.",
  },
  {
    key: "estimate",
    label: "Estimate",
    hint: "Sent when an estimate is ready for approval.",
  },
  {
    key: "ready",
    label: "Ready for pickup",
    hint: "Sent when the device is ready to collect.",
  },
  {
    key: "overdue",
    label: "Overdue",
    hint: "Reminder when pickup is late.",
  },
];

const PLACEHOLDER_HELP =
  "Placeholders: {customer}, {ticket}, {claim}, {device}, {due}, {promise}, {shop}, {phone}";

export default function MessageTemplatesSettingsPage() {
  const [templates, setTemplates] = useState<MessageTemplates | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<MessageTemplates>("/api/settings/messages");
      setTemplates(data);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load message templates.");
      setTemplates(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function updateField(key: keyof MessageTemplates, value: string) {
    setTemplates((current) => (current ? { ...current, [key]: value } : current));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!templates) return;
    setSubmitting(true);
    setError(null);
    setSuccess(false);
    try {
      const saved = await api<MessageTemplates>("/api/settings/messages", {
        method: "PATCH",
        body: templates,
      } as unknown as Parameters<typeof api>[1]);
      setTemplates(saved);
      setSuccess(true);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not save message templates.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">WhatsApp messages</h1>
          <p className="text-muted-foreground text-sm">
            Edit templates staff copy or open in WhatsApp. {PLACEHOLDER_HELP}
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm">
          <Link href="/settings/profile" className="text-primary hover:underline">
            Profile
          </Link>
          <span className="text-muted-foreground">·</span>
          <Link href="/settings/policies" className="text-primary hover:underline">
            Policies
          </Link>
          <span className="text-muted-foreground">·</span>
          <Link href="/settings/labels" className="text-primary hover:underline">
            Labels
          </Link>
          <span className="text-muted-foreground">·</span>
          <span className="font-medium text-foreground">Messages</span>
        </nav>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : !templates ? (
        <Card>
          <CardContent className="flex flex-col gap-3 py-8">
            <p className="text-destructive text-sm break-words" role="alert">
              {error ?? "Message templates are unavailable."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Templates</CardTitle>
            <CardDescription>
              Owner and manager can edit. Front desk uses these on tickets only.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex w-full flex-col gap-5" onSubmit={onSubmit}>
              {FIELDS.map(({ key, label, hint }) => (
                <div key={key} className="flex w-full flex-col gap-2">
                  <Label htmlFor={`template-${key}`}>{label}</Label>
                  <p className="text-muted-foreground text-xs">{hint}</p>
                  <Textarea
                    id={`template-${key}`}
                    value={templates[key]}
                    onChange={(event) => updateField(key, event.target.value)}
                    rows={4}
                    className="w-full break-words"
                  />
                </div>
              ))}

              {error ? (
                <p className="text-destructive text-sm break-words" role="alert">
                  {error}
                </p>
              ) : null}
              {success ? (
                <p className="text-sm text-emerald-600" role="status">
                  Templates saved.
                </p>
              ) : null}
              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "Saving…" : "Save templates"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </section>
  );
}