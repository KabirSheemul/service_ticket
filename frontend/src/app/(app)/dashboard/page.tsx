import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";

type SessionResponse = {
  user: { fullName: string };
  shop: { name: string };
  permissions: string[];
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

export default async function DashboardPage() {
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

  return (
    <section className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-muted-foreground text-sm">
        Operations widgets and live metrics arrive in a later ticket. You are
        signed in to {session.shop.name} as {session.user.fullName}.
      </p>
    </section>
  );
}