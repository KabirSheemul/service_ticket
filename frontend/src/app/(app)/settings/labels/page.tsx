"use client";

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
import { api, type ApiErrorBody } from "@/lib/api";

type TagRow = { id: string; label: string; color: string };

type StatusRow = { status: string; displayName: string };

function errorMessage(caught: unknown): string {
  const body = caught as ApiErrorBody;
  return body?.error?.message ?? "Something went wrong.";
}

export default function SettingsLabelsPage() {
  const [tags, setTags] = useState<TagRow[] | null>(null);
  const [statuses, setStatuses] = useState<StatusRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState("");
  const [newColor, setNewColor] = useState("#1D4ED8");
  const [addingTag, setAddingTag] = useState(false);
  const [statusEdits, setStatusEdits] = useState<Record<string, string>>({});
  const [savingStatus, setSavingStatus] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [tagRes, statusRes] = await Promise.all([
        api<{ tags: TagRow[] }>("/api/settings/labels/tags"),
        api<{ statuses: StatusRow[] }>("/api/settings/labels/statuses"),
      ]);
      setTags(tagRes.tags);
      setStatuses(statusRes.statuses);
      const nextEdits: Record<string, string> = {};
      for (const row of statusRes.statuses) {
        nextEdits[row.status] = row.displayName;
      }
      setStatusEdits(nextEdits);
    } catch (caught) {
      setLoadError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAddTag(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTagError(null);
    setAddingTag(true);
    try {
      await api<TagRow>("/api/settings/labels/tags", {
        method: "POST",
        body: { label: newLabel, color: newColor },
      } as unknown as Parameters<typeof api>[1]);
      setNewLabel("");
      setNewColor("#1D4ED8");
      await load();
    } catch (caught) {
      setTagError(errorMessage(caught));
    } finally {
      setAddingTag(false);
    }
  }

  async function onDeleteTag(id: string) {
    setTagError(null);
    setDeletingId(id);
    try {
      await api(`/api/settings/labels/tags/${id}`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setTagError(errorMessage(caught));
    } finally {
      setDeletingId(null);
    }
  }

  async function onSaveStatus(status: string) {
    setStatusError(null);
    setSavingStatus(status);
    try {
      await api<StatusRow>("/api/settings/labels/statuses", {
        method: "PUT",
        body: { status, displayName: statusEdits[status] ?? "" },
      } as unknown as Parameters<typeof api>[1]);
      await load();
    } catch (caught) {
      setStatusError(errorMessage(caught));
    } finally {
      setSavingStatus(null);
    }
  }

  const tagsEmpty = tags !== null && tags.length === 0;

  return (
    <section className="mx-auto w-full max-w-lg space-y-6 px-1">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Labels</h1>
        <p className="text-muted-foreground text-sm">
          Custom tags and ticket status display names for your shop.
        </p>
      </div>

      {loadError ? (
        <p className="text-destructive text-sm" role="alert">
          {loadError}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Tags</CardTitle>
          <CardDescription>
            {tagsEmpty
              ? "Tags are optional labels such as water-damage."
              : "Short labels you can apply to tickets later."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {tags === null ? (
            <p className="text-muted-foreground text-sm">Loading tags…</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {tags.map((tag) => (
                <li
                  key={tag.id}
                  className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-3 shrink-0 rounded-full border"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden
                    />
                    <span className="truncate font-medium">{tag.label}</span>
                    <span className="text-muted-foreground truncate text-xs">
                      {tag.color}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                    disabled={deletingId === tag.id}
                    onClick={() => void onDeleteTag(tag.id)}
                  >
                    {deletingId === tag.id ? "Removing…" : "Remove"}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <form className="flex flex-col gap-3" onSubmit={onAddTag}>
            <div className="space-y-2">
              <Label htmlFor="tag-label">New tag</Label>
              <Input
                id="tag-label"
                value={newLabel}
                onChange={(event) => setNewLabel(event.target.value)}
                placeholder="water-damage"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tag-color">Color</Label>
              <Input
                id="tag-color"
                value={newColor}
                onChange={(event) => setNewColor(event.target.value)}
                placeholder="#1D4ED8 or amber"
                required
              />
            </div>
            {tagError ? (
              <p className="text-destructive text-sm" role="alert">
                {tagError}
              </p>
            ) : null}
            <Button type="submit" disabled={addingTag}>
              {addingTag ? "Adding…" : "Add tag"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Status names</CardTitle>
          <CardDescription>
            Override how each ticket status appears in the app.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {statuses === null ? (
            <p className="text-muted-foreground text-sm">Loading statuses…</p>
          ) : (
            statuses.map((row) => (
              <div key={row.status} className="flex flex-col gap-2">
                <Label htmlFor={`status-${row.status}`}>{row.status}</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id={`status-${row.status}`}
                    value={statusEdits[row.status] ?? row.displayName}
                    onChange={(event) =>
                      setStatusEdits((prev) => ({
                        ...prev,
                        [row.status]: event.target.value,
                      }))
                    }
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full shrink-0 sm:w-auto"
                    disabled={savingStatus === row.status}
                    onClick={() => void onSaveStatus(row.status)}
                  >
                    {savingStatus === row.status ? "Saving…" : "Save"}
                  </Button>
                </div>
              </div>
            ))
          )}
          {statusError ? (
            <p className="text-destructive text-sm" role="alert">
              {statusError}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}