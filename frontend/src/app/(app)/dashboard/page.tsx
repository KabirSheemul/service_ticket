import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type SessionResponse = {
  user: { id: string; fullName: string; role: string };
  shop: { name: string };
  permissions: string[];
};

type DashboardResponse = {
  intakeToday: number;
  ready: number;
  deliveredToday: number;
  slaBreach: number;
  mine: { open: number; slaBreach: number };
};

async function loadSession(): Promise<SessionResponse | null> {
  const jar = await cookies();
  const token = jar.get("st_session")?.value;
  if (!token) return null;

  const apiBase = process.env.API_URL ?? "http://127.0.0.1:4000";
  const response = await fetch(`${apiBase}/api/auth/session`, {
    headers: { cookie: `st_session=${token}` },
    cache: "no-store",
  });
  if (!response.ok) return null;
  return (await response.json()) as SessionResponse;
}

async function loadDashboard(token: string): Promise<DashboardResponse | null> {
  const apiBase = process.env.API_URL ?? "http://127.0.0.1:4000";
  const response = await fetch(`${apiBase}/api/dashboard`, {
    headers: { cookie: `st_session=${token}` },
    cache: "no-store",
  });
  if (!response.ok) return null;
  return (await response.json()) as DashboardResponse;
}

type MetricCardProps = {
  href: string;
  label: string;
  value: number;
};

function MetricCard({ href, label, value }: MetricCardProps) {
  return (
    <Link href={href} className="w-full min-w-0 flex-1 sm:min-w-[10.5rem] sm:w-auto">
      <Card className="h-full transition-colors hover:bg-muted/40">
        <CardHeader className="pb-1">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            {label}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-semibold tabular-nums tracking-tight">
            {value}
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}

export default async function DashboardPage() {
  const jar = await cookies();
  const token = jar.get("st_session")?.value;

  const session = await loadSession();
  if (!session) {
    redirect("/login");
  }

  if (!session.permissions.includes("dashboard.view")) {
    return (
      <section className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          Your role cannot open the dashboard.
        </p>
        <Link
          href="/login"
          className={buttonVariants({ variant: "outline" })}
        >
          Return to sign in
        </Link>
      </section>
    );
  }

  const metrics =
    token !== undefined ? await loadDashboard(token) : null;

  const assignedQuery = `/tickets?assignedToId=${encodeURIComponent(session.user.id)}`;

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground text-sm">
          {session.shop.name} · {session.user.fullName}
        </p>
      </div>

      {metrics === null ? (
        <p className="text-muted-foreground text-sm">
          Could not load dashboard metrics.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <MetricCard
              href="/tickets"
              label="Today's intake"
              value={metrics.intakeToday}
            />
            <MetricCard
              href="/tickets?status=READY"
              label="Ready"
              value={metrics.ready}
            />
            <MetricCard
              href="/tickets?status=DELIVERED"
              label="Delivered today"
              value={metrics.deliveredToday}
            />
            <MetricCard
              href="/tickets"
              label="SLA breaches"
              value={metrics.slaBreach}
            />
          </div>

          {session.user.role === "TECHNICIAN" ? (
            <div className="space-y-2">
              <h2 className="text-sm font-medium">Assigned to me</h2>
              <div className="flex flex-wrap gap-3">
                <MetricCard
                  href={assignedQuery}
                  label="Open"
                  value={metrics.mine.open}
                />
                <MetricCard
                  href={assignedQuery}
                  label="SLA breaches"
                  value={metrics.mine.slaBreach}
                />
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}