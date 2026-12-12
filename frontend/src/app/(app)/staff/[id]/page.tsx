"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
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
import { api, type ApiErrorBody } from "@/lib/api";

type StaffRole = "OWNER" | "MANAGER" | "FRONT_DESK" | "TECHNICIAN";

type StaffDetail = {
  id: string;
  fullName: string;
  username: string;
  role: StaffRole;
  isActive: boolean;
};

type SessionResponse = {
  user: { id: string };
  permissions: string[];
};

const ROLE_OPTIONS: { value: StaffRole; label: string }[] = [
  { value: "OWNER", label: "Owner" },
  { value: "MANAGER", label: "Manager" },
  { value: "FRONT_DESK", label: "Front desk" },
  { value: "TECHNICIAN", label: "Technician" },
];

export default function StaffDetailPage() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();

  const [member, setMember] = useState<StaffDetail | null>(null);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [canGrantOwner, setCanGrantOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<StaffRole>("TECHNICIAN");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, session] = await Promise.all([
        api<StaffDetail>(`/api/staff/${id}`),
        api<SessionResponse>("/api/auth/session"),
      ]);
      setMember(detail);
      setSessionUserId(session.user.id);
      setCanGrantOwner(session.permissions.includes("staff.grant_owner"));
      setFullName(detail.fullName);
      setUsername(detail.username);
      setRole(detail.role);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load staff member.");
      setMember(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const isSelf = member !== null && sessionUserId === member.id;
  const targetIsOwner = member?.role === "OWNER";
  const roleLocked = targetIsOwner && !canGrantOwner;

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member) return;
    setSaving(true);
    setSaveError(null);
    try {
      const body: Record<string, unknown> = {
        fullName,
        username,
      };
      if (!roleLocked) {
        body.role = role;
      }
      if (temporaryPassword.trim()) {
        body.temporaryPassword = temporaryPassword;
      }
      const updated = await api<StaffDetail>(`/api/staff/${member.id}`, {
        method: "PATCH",
        body,
      } as unknown as Parameters<typeof api>[1]);
      setMember(updated);
      setTemporaryPassword("");
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setSaveError(body?.error?.message ?? "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function setActive(nextActive: boolean) {
    if (!member) return;
    setStatusSaving(true);
    setStatusError(null);
    try {
      const updated = await api<StaffDetail>(`/api/staff/${member.id}`, {
        method: "PATCH",
        body: { isActive: nextActive },
      } as unknown as Parameters<typeof api>[1]);
      setMember(updated);
      router.refresh();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setStatusError(body?.error?.message ?? "Could not update status.");
    } finally {
      setStatusSaving(false);
    }
  }

  if (loading) {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }

  if (!member) {
    return (
      <section className="mx-auto flex w-full max-w-lg flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Staff member</h1>
        <p className="text-destructive text-sm" role="alert">
          {error ?? "Staff member not found."}
        </p>
        <Link href="/staff" className={buttonVariants({ variant: "outline" })}>
          Back to staff
        </Link>
      </section>
    );
  }

  const roleOptions = canGrantOwner
    ? ROLE_OPTIONS
    : ROLE_OPTIONS.filter((option) => option.value !== "OWNER");

  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{member.fullName}</h1>
          <p className="text-muted-foreground text-sm">
            @{member.username} · {member.isActive ? "Active" : "Inactive"}
          </p>
        </div>
        <Link href="/staff" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to staff
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Edit account</CardTitle>
          <CardDescription>
            {roleLocked
              ? "Only an owner can change another owner account."
              : "Update name, username, role, or set a new temporary password."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSave}>
            <div className="space-y-2">
              <Label htmlFor="edit-full-name">Full name</Label>
              <Input
                id="edit-full-name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                required
                disabled={roleLocked}
                className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-username">Username</Label>
              <Input
                id="edit-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
                disabled={roleLocked}
                className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select
                value={role}
                onValueChange={(value) => setRole(value as StaffRole)}
                disabled={roleLocked}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roleOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-temp-password">Temporary password</Label>
              <Input
                id="edit-temp-password"
                type="password"
                value={temporaryPassword}
                onChange={(event) => setTemporaryPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="Leave blank to keep current"
                disabled={roleLocked}
                className="w-full"
              />
            </div>
            {saveError ? (
              <p className="text-destructive text-sm" role="alert">
                {saveError}
              </p>
            ) : null}
            <Button type="submit" disabled={saving || roleLocked} className="w-full">
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Access</CardTitle>
          <CardDescription>
            Deactivated users cannot sign in and lose active sessions.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {statusError ? (
            <p className="text-destructive text-sm" role="alert">
              {statusError}
            </p>
          ) : null}
          {member.isActive ? (
            <Button
              type="button"
              variant="destructive"
              className="w-full"
              disabled={statusSaving || isSelf || roleLocked}
              onClick={() => void setActive(false)}
            >
              {statusSaving ? "Updating…" : "Deactivate account"}
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={statusSaving || roleLocked}
              onClick={() => void setActive(true)}
            >
              {statusSaving ? "Updating…" : "Reactivate account"}
            </Button>
          )}
          {isSelf ? (
            <p className="text-muted-foreground text-sm">
              You cannot deactivate your own account.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}