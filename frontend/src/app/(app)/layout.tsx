import { discoverNav } from "@/lib/nav";

import { Shell } from "./shell";

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const navItems = await discoverNav();
  return <Shell navItems={navItems}>{children}</Shell>;
}