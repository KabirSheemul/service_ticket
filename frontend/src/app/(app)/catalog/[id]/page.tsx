"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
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
import { api, type ApiErrorBody } from "@/lib/api";

type ModelRow = { id: string; name: string; brandId: string; isActive: boolean };

type BrandWithModels = {
  id: string;
  name: string;
  isActive: boolean;
  models: ModelRow[];
};

export default function BrandDetailPage() {
  const params = useParams();
  const brandId = typeof params.id === "string" ? params.id : "";
  const [brand, setBrand] = useState<BrandWithModels | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modelName, setModelName] = useState("");
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelSubmitting, setModelSubmitting] = useState(false);

  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);

  const load = useCallback(async () => {
    if (!brandId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ brands: BrandWithModels[] }>("/api/catalog/brands");
      const match = data.brands.find((row) => row.id === brandId) ?? null;
      setBrand(match);
      if (!match) {
        setError("Brand not found.");
      }
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setError(body?.error?.message ?? "Could not load brand.");
      setBrand(null);
    } finally {
      setLoading(false);
    }
  }, [brandId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeModels = useMemo(
    () => (brand?.models ?? []).filter((model) => model.isActive),
    [brand],
  );
  const inactiveModels = useMemo(
    () => (brand?.models ?? []).filter((model) => !model.isActive),
    [brand],
  );

  async function addModel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!brandId) return;
    setModelSubmitting(true);
    setModelError(null);
    try {
      await api<ModelRow>(`/api/catalog/brands/${brandId}/models`, {
        method: "POST",
        body: { name: modelName },
      } as unknown as Parameters<typeof api>[1]);
      setModelName("");
      await load();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setModelError(body?.error?.message ?? "Could not add model.");
    } finally {
      setModelSubmitting(false);
    }
  }

  async function deactivateBrand() {
    if (!brand || !brand.isActive) return;
    setStatusSaving(true);
    setStatusError(null);
    try {
      await api(`/api/catalog/brands/${brand.id}`, {
        method: "PATCH",
        body: { isActive: false },
      } as unknown as Parameters<typeof api>[1]);
      await load();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setStatusError(body?.error?.message ?? "Could not deactivate brand.");
    } finally {
      setStatusSaving(false);
    }
  }

  async function deactivateModel(modelId: string) {
    setStatusSaving(true);
    setStatusError(null);
    try {
      await api(`/api/catalog/models/${modelId}`, {
        method: "PATCH",
        body: { isActive: false },
      } as unknown as Parameters<typeof api>[1]);
      await load();
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setStatusError(body?.error?.message ?? "Could not deactivate model.");
    } finally {
      setStatusSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="mx-auto max-w-lg">
        <p className="text-muted-foreground text-sm">Loading…</p>
      </section>
    );
  }

  if (!brand) {
    return (
      <section className="mx-auto flex min-w-0 w-full max-w-lg flex-col gap-4">
        <p className="text-destructive text-sm" role="alert">
          {error ?? "Brand not found."}
        </p>
        <Link href="/catalog" className={buttonVariants({ size: "sm", variant: "outline" })}>
          Back to catalog
        </Link>
      </section>
    );
  }

  return (
    <section className="mx-auto flex min-w-0 w-full max-w-lg flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{brand.name}</h1>
          <p className="text-muted-foreground text-sm">Models under this brand.</p>
          {!brand.isActive ? <Badge variant="secondary">Brand inactive</Badge> : null}
        </div>
        <Link href="/catalog" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Add model</CardTitle>
          <CardDescription>Model names must be unique within the brand.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={addModel}>
            <div className="space-y-2">
              <Label htmlFor="model-name">Model name</Label>
              <Input
                id="model-name"
                value={modelName}
                onChange={(event) => setModelName(event.target.value)}
                required
              />
            </div>
            {modelError ? (
              <p className="text-destructive text-sm" role="alert">
                {modelError}
              </p>
            ) : null}
            <Button type="submit" disabled={modelSubmitting || !brand.isActive} className="w-full">
              {modelSubmitting ? "Saving…" : "Add model"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Active models</h2>
        {activeModels.length === 0 ? (
          <p className="text-muted-foreground text-sm">No active models yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {activeModels.map((model) => (
              <li
                key={model.id}
                className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="font-medium">{model.name}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={statusSaving}
                  className="w-full sm:w-auto"
                  onClick={() => void deactivateModel(model.id)}
                >
                  Deactivate
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {inactiveModels.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Inactive models</h2>
          <ul className="flex flex-col gap-2">
            {inactiveModels.map((model) => (
              <li
                key={model.id}
                className="rounded-lg border bg-muted/30 px-4 py-3 text-sm text-muted-foreground"
              >
                {model.name}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {brand.isActive ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <p className="text-muted-foreground text-sm">
              Deactivated brands and models stay on old tickets but disappear from search.
            </p>
            {statusError ? (
              <p className="text-destructive text-sm" role="alert">
                {statusError}
              </p>
            ) : null}
            <Button
              type="button"
              variant="destructive"
              disabled={statusSaving}
              className="w-full"
              onClick={() => void deactivateBrand()}
            >
              {statusSaving ? "Updating…" : "Deactivate brand"}
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}