"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, type ApiErrorBody } from "@/lib/api";

type BrandRow = {
  id: string;
  name: string;
  isActive: boolean;
  models: { id: string; name: string; brandId: string; isActive: boolean }[];
};

type ModelSearchRow = {
  id: string;
  name: string;
  brandId: string;
  brandName: string;
};

export default function CatalogPage() {
  const [brands, setBrands] = useState<BrandRow[]>([]);
  const [brandsLoading, setBrandsLoading] = useState(true);
  const [brandsError, setBrandsError] = useState<string | null>(null);

  const [modelQuery, setModelQuery] = useState("");
  const [models, setModels] = useState<ModelSearchRow[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  const loadBrands = useCallback(async () => {
    setBrandsLoading(true);
    setBrandsError(null);
    try {
      const data = await api<{ brands: BrandRow[] }>("/api/catalog/brands");
      setBrands(data.brands);
    } catch (caught) {
      const body = caught as ApiErrorBody;
      setBrandsError(body?.error?.message ?? "Could not load brands.");
      setBrands([]);
    } finally {
      setBrandsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBrands();
  }, [loadBrands]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
        setModelsLoading(true);
        setModelsError(null);
        try {
          const data = await api<{ models: ModelSearchRow[] }>(
            `/api/catalog/models?q=${encodeURIComponent(modelQuery)}`,
          );
          setModels(data.models);
        } catch (caught) {
          const body = caught as ApiErrorBody;
          setModelsError(body?.error?.message ?? "Could not search models.");
          setModels([]);
        } finally {
          setModelsLoading(false);
        }
      })();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [modelQuery]);

  const emptyBrands = !brandsLoading && brands.length === 0;

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Catalog</h1>
          <p className="text-muted-foreground text-sm">
            Manage device brands and models for ticket intake.
          </p>
        </div>
        <Link href="/catalog/new" className={buttonVariants({ size: "sm" })}>
          Add brand
        </Link>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Search models</h2>
        <Input
          aria-label="Search device models"
          placeholder="Model name"
          value={modelQuery}
          onChange={(event) => setModelQuery(event.target.value)}
          className="w-full"
        />
        {modelsError ? (
          <p className="text-destructive text-sm" role="alert">
            {modelsError}
          </p>
        ) : null}
        {modelsLoading ? (
          <p className="text-muted-foreground text-sm">Searching…</p>
        ) : models.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {models.map((model) => (
              <li
                key={model.id}
                className="rounded-lg border bg-card px-4 py-3 text-sm"
              >
                <p className="font-medium">{model.name}</p>
                <p className="text-muted-foreground">{model.brandName}</p>
              </li>
            ))}
          </ul>
        ) : modelQuery.trim() !== "" ? (
          <p className="text-muted-foreground text-sm">No active models match.</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Brands</h2>
        {brandsError ? (
          <p className="text-destructive text-sm" role="alert">
            {brandsError}
          </p>
        ) : null}
        {brandsLoading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : emptyBrands ? (
          <Card>
            <CardContent className="flex flex-col items-start gap-3 py-8">
              <p className="text-muted-foreground text-sm">
                No brands yet. Add the first brand for your shop.
              </p>
              <Link href="/catalog/new" className={buttonVariants({ size: "sm" })}>
                Add brand
              </Link>
            </CardContent>
          </Card>
        ) : (
          <ul className="flex flex-col gap-2">
            {brands.map((brand) => (
              <li key={brand.id}>
                <Link
                  href={`/catalog/${brand.id}`}
                  className="block rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{brand.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {brand.models.length} model
                        {brand.models.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    {!brand.isActive ? (
                      <Badge variant="secondary">Inactive</Badge>
                    ) : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}