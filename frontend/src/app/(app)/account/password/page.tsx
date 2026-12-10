"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(false);
    setSubmitting(true);
    try {
      await api("/api/auth/password", {
        method: "POST",
        body: { oldPassword, newPassword },
      } as unknown as Parameters<typeof api>[1]);
      setSuccess(true);
      setOldPassword("");
      setNewPassword("");
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not update password.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="max-w-md space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Change password</h1>
        <p className="text-muted-foreground text-sm">
          Choose a new password for your staff account.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Update password</CardTitle>
          <CardDescription>Your current password is required.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="old-password">Current password</Label>
              <Input
                id="old-password"
                type="password"
                autoComplete="current-password"
                value={oldPassword}
                onChange={(event) => setOldPassword(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
              />
            </div>
            {error ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}
            {success ? (
              <p className="text-sm text-emerald-600" role="status">
                Password updated.
              </p>
            ) : null}
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save password"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}