"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { NavItem } from "@/lib/nav";

type SessionResponse = {
  user: { id: string; username: string; fullName: string; role: string };
  shop: { id: string; name: string };
  permissions: string[];
};

type ShellProps = {
  navItems: NavItem[];
  children: React.ReactNode;
};

export function Shell({ navItems, children }: ShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api<SessionResponse>("/api/auth/session");
        if (!cancelled) setSession(data);
      } catch {
        if (!cancelled) {
          router.replace("/login");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const visibleNav = useMemo(() => {
    if (!session) return [];
    const granted = new Set(session.permissions);
    return navItems.filter((item) => granted.has(item.permission));
  }, [navItems, session]);

  async function onLogout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      // Cookie clear is best-effort if the session already expired.
    }
    router.replace("/login");
    router.refresh();
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground text-sm">
        Loading…
      </div>
    );
  }

  if (!session) {
    return null;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{session.shop.name}</p>
            <p className="truncate text-muted-foreground text-sm">
              {session.user.fullName}
            </p>
          </div>
          <nav className="flex w-full flex-wrap items-center gap-1 sm:w-auto">
            {visibleNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={buttonVariants({
                  variant: pathname === item.href ? "secondary" : "ghost",
                  size: "sm",
                })}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
            <Link
              href="/account/password"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Change password
            </Link>
            <Button variant="outline" size="sm" onClick={() => void onLogout()}>
              Log out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto min-w-0 w-full max-w-6xl flex-1 px-4 py-6">
        {children}
      </main>
    </div>
  );
}