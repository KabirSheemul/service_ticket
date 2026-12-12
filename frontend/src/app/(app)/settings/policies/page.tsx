"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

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
import { api, type ApiErrorBody } from "@/lib/api";

type Policies = {
  allowCreditDelivery: boolean;
  allowWalkinWithoutPhone: boolean;
  stockDeductOn: "ON_ADD" | "ON_DELIVER";
  technicianCanCollectPay: boolean;
  imeiRequiredMode: "WARN" | "REQUIRED" | "OFF";
  defaultPromiseHours: number;
  unclaimedAfterDays: number;
};

type SessionResponse = {
  permissions: string[];
};

export default function ShopPoliciesSettingsPage() {
  const [policies, setPolicies] = useState<Policies | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const canEdit = useMemo(
    () => permissions.includes("settings.manage"),
    [permissions],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [policyData, session] = await Promise.all([
        api<Policies>("/api/settings/policies"),
        api<SessionResponse>("/api/auth/session"),
      ]);
      setPolicies(policyData);
      setPermissions(session.permissions);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load shop policies.");
      setPolicies(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function updatePolicy<K extends keyof Policies>(key: K, value: Policies[K]) {
    setPolicies((current) => (current ? { ...current, [key]: value } : current));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policies || !canEdit) return;
    setSubmitting(true);
    setError(null);
    setSuccess(false);
    try {
      const saved = await api<Policies>("/api/settings/policies", {
        method: "PATCH",
        body: policies,
      } as unknown as Parameters<typeof api>[1]);
      setPolicies(saved);
      setSuccess(true);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not save shop policies.");
    } finally {
      setSubmitting(false);
    }
  }

  const disabled = !canEdit;

  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Shop policies</h1>
          <p className="text-muted-foreground text-sm">
            Counter rules and defaults. Only the owner can change these.
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm">
          <Link href="/settings/profile" className="text-primary hover:underline">
            Profile
          </Link>
          <span className="text-muted-foreground">·</span>
          <span className="font-medium text-foreground">Policies</span>
          <span className="text-muted-foreground">·</span>
          <Link href="/settings/labels" className="text-primary hover:underline">
            Labels
          </Link>
          <span className="text-muted-foreground">·</span>
          <Link href="/settings/messages" className="text-primary hover:underline">
            Messages
          </Link>
        </nav>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : !policies ? (
        <Card>
          <CardContent className="flex flex-col gap-3 py-8">
            <p className="text-destructive text-sm" role="alert">
              {error ?? "Shop policies are unavailable."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Policies</CardTitle>
            <CardDescription>
              {canEdit
                ? "Changes apply immediately for new tickets and counter flows."
                : "You can view policies. Ask the owner to change them."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-5" onSubmit={onSubmit}>
              <label className="flex items-start gap-3">
                <Checkbox
                  checked={policies.allowCreditDelivery}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    updatePolicy("allowCreditDelivery", checked === true)
                  }
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium">Allow credit delivery</span>
                  <span className="text-muted-foreground block text-sm">
                    Let tickets leave unpaid when the shop allows it.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3">
                <Checkbox
                  checked={policies.allowWalkinWithoutPhone}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    updatePolicy("allowWalkinWithoutPhone", checked === true)
                  }
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium">Walk-in without phone</span>
                  <span className="text-muted-foreground block text-sm">
                    Permit customers with no phone on file.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3">
                <Checkbox
                  checked={policies.technicianCanCollectPay}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    updatePolicy("technicianCanCollectPay", checked === true)
                  }
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium">Technician can collect payment</span>
                  <span className="text-muted-foreground block text-sm">
                    Allow technicians to record payments at handover.
                  </span>
                </span>
              </label>

              <div className="space-y-2">
                <Label htmlFor="stock-deduct-on">Stock deduct on</Label>
                <Select
                  value={policies.stockDeductOn}
                  disabled={disabled}
                  onValueChange={(value) =>
                    updatePolicy("stockDeductOn", value as Policies["stockDeductOn"])
                  }
                >
                  <SelectTrigger id="stock-deduct-on" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ON_ADD">When item is added to ticket</SelectItem>
                    <SelectItem value="ON_DELIVER">When ticket is delivered</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="imei-mode">IMEI requirement</Label>
                <Select
                  value={policies.imeiRequiredMode}
                  disabled={disabled}
                  onValueChange={(value) =>
                    updatePolicy("imeiRequiredMode", value as Policies["imeiRequiredMode"])
                  }
                >
                  <SelectTrigger id="imei-mode" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="OFF">Off</SelectItem>
                    <SelectItem value="WARN">Warn</SelectItem>
                    <SelectItem value="REQUIRED">Required</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="promise-hours">Default promise (hours)</Label>
                <Input
                  id="promise-hours"
                  type="number"
                  min={0}
                  step={1}
                  disabled={disabled}
                  value={policies.defaultPromiseHours}
                  onChange={(event) =>
                    updatePolicy("defaultPromiseHours", Number(event.target.value))
                  }
                  className="w-full"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="unclaimed-days">Unclaimed after (days)</Label>
                <Input
                  id="unclaimed-days"
                  type="number"
                  min={0}
                  step={1}
                  disabled={disabled}
                  value={policies.unclaimedAfterDays}
                  onChange={(event) =>
                    updatePolicy("unclaimedAfterDays", Number(event.target.value))
                  }
                  className="w-full"
                />
              </div>

              {error ? (
                <p className="text-destructive text-sm" role="alert">
                  {error}
                </p>
              ) : null}
              {success ? (
                <p className="text-sm text-emerald-600" role="status">
                  Policies saved.
                </p>
              ) : null}
              {canEdit ? (
                <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
                  {submitting ? "Saving…" : "Save policies"}
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>
      )}
    </section>
  );
}