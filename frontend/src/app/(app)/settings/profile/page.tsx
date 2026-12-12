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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

type Profile = {
  name: string;
  phone: string | null;
  altPhone: string | null;
  address: string | null;
  logoUrl: string | null;
  slipFooterEn: string | null;
  slipFooterBn: string | null;
};

function fieldValue(value: string | null | undefined): string {
  return value ?? "";
}

export default function ShopProfileSettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [altPhone, setAltPhone] = useState("");
  const [address, setAddress] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [slipFooterEn, setSlipFooterEn] = useState("");
  const [slipFooterBn, setSlipFooterBn] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const applyProfile = useCallback((data: Profile) => {
    setProfile(data);
    setName(data.name);
    setPhone(fieldValue(data.phone));
    setAltPhone(fieldValue(data.altPhone));
    setAddress(fieldValue(data.address));
    setLogoUrl(fieldValue(data.logoUrl));
    setSlipFooterEn(fieldValue(data.slipFooterEn));
    setSlipFooterBn(fieldValue(data.slipFooterBn));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<Profile>("/api/settings/profile");
      applyProfile(data);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load shop profile.");
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(false);
    try {
      const saved = await api<Profile>("/api/settings/profile", {
        method: "PATCH",
        body: {
          name,
          phone,
          altPhone,
          address,
          logoUrl,
          slipFooterEn,
          slipFooterBn,
        },
      } as unknown as Parameters<typeof api>[1]);
      applyProfile(saved);
      setSuccess(true);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not save shop profile.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Shop profile</h1>
          <p className="text-muted-foreground text-sm">
            Name, contact details, and slip footers for this shop.
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm">
          <span className="font-medium text-foreground">Profile</span>
          <span className="text-muted-foreground">·</span>
          <Link href="/settings/policies" className="text-primary hover:underline">
            Policies
          </Link>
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
      ) : !profile ? (
        <Card>
          <CardContent className="flex flex-col gap-3 py-8">
            <p className="text-destructive text-sm" role="alert">
              {error ?? "Shop profile is unavailable."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>
              Logo is a public URL for print slips. Bangla footer text appears on slips only.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={onSubmit}>
              <div className="space-y-2">
                <Label htmlFor="shop-name">Shop name</Label>
                <Input
                  id="shop-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  className="w-full"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="shop-phone">Primary phone</Label>
                <Input
                  id="shop-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className="w-full"
                  inputMode="tel"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="shop-alt-phone">Alternate phone</Label>
                <Input
                  id="shop-alt-phone"
                  value={altPhone}
                  onChange={(event) => setAltPhone(event.target.value)}
                  className="w-full"
                  inputMode="tel"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="shop-address">Address</Label>
                <Textarea
                  id="shop-address"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  rows={3}
                  className="w-full"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="shop-logo">Logo URL</Label>
                <Input
                  id="shop-logo"
                  type="url"
                  value={logoUrl}
                  onChange={(event) => setLogoUrl(event.target.value)}
                  placeholder="https://"
                  className="w-full"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="slip-footer-en">Slip footer (English)</Label>
                <Textarea
                  id="slip-footer-en"
                  value={slipFooterEn}
                  onChange={(event) => setSlipFooterEn(event.target.value)}
                  rows={2}
                  className="w-full"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="slip-footer-bn">Slip footer (Bangla)</Label>
                <Textarea
                  id="slip-footer-bn"
                  value={slipFooterBn}
                  onChange={(event) => setSlipFooterBn(event.target.value)}
                  rows={2}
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
                  Profile saved.
                </p>
              ) : null}
              <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
                {submitting ? "Saving…" : "Save profile"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </section>
  );
}