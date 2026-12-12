"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, type ApiErrorBody } from "@/lib/api";

type StaffRole = "OWNER" | "MANAGER" | "FRONT_DESK" | "TECHNICIAN";

type StaffRow = {
  id: string;
  fullName: string;
  username: string;
  role: StaffRole;
  isActive: boolean;
};

const ROLE_LABELS: Record<StaffRole, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  FRONT_DESK: "Front desk",
  TECHNICIAN: "Technician",
};

export default function StaffPage() {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ staff: StaffRow[] }>("/api/staff");
      setStaff(data.staff);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load staff.");
      setStaff([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const empty = !loading && staff.length === 0;

  return (
    <section className="flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Staff</h1>
          <p className="text-muted-foreground text-sm">
            Shop users, roles, and access for the counter.
          </p>
        </div>
        <Link href="/staff/new" className={buttonVariants({ size: "sm", className: "w-full" })}>
          Add staff member
        </Link>
      </div>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : empty ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 py-8">
            <p className="text-muted-foreground text-sm">
              No staff listed yet. Create the first account.
            </p>
            <Link href="/staff/new" className={buttonVariants({ size: "sm" })}>
              Create staff member
            </Link>
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {staff.map((member) => (
            <li key={member.id}>
              <Link
                href={`/staff/${member.id}`}
                className="block rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex flex-col gap-1">
                  <p className="font-medium">{member.fullName}</p>
                  <p className="text-muted-foreground text-sm">
                    @{member.username} · {ROLE_LABELS[member.role]}
                  </p>
                  <p
                    className={
                      member.isActive
                        ? "text-sm text-emerald-700 dark:text-emerald-400"
                        : "text-muted-foreground text-sm"
                    }
                  >
                    {member.isActive ? "Active" : "Inactive"}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}