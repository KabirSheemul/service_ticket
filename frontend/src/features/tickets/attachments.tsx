"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api, type ApiErrorBody } from "@/lib/api";

type AttachmentMeta = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

export function Attachments() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";
  const inputRef = useRef<HTMLInputElement>(null);

  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    if (!ticketId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api<{ attachments: AttachmentMeta[] }>(
        `/api/tickets/${ticketId}/attachments`,
      );
      setAttachments(data.attachments);
    } catch (err) {
      const message =
        err && typeof err === "object" && "error" in err
          ? (err as ApiErrorBody).error.message
          : "Could not load photos";
      setError(message);
      setAttachments([]);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onFileSelected(file: File | undefined) {
    if (!file || !ticketId) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/tickets/${ticketId}/attachments`, {
        method: "POST",
        body: form,
        credentials: "include",
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message =
          data && typeof data === "object" && "error" in data
            ? (data as ApiErrorBody).error.message
            : "Upload failed";
        setError(message);
        return;
      }
      await load();
    } catch {
      setError("Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section className="flex min-w-0 max-w-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="text-base">Device photos</Label>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            id="ticket-photo-upload"
            onChange={(event) => void onFileSelected(event.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading || !ticketId}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? "Uploading…" : "Upload photo"}
          </Button>
        </div>
      </div>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading photos…</p>
      ) : attachments.length === 0 ? (
        <p className="text-muted-foreground text-sm">No photos yet.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {attachments.map((item) => (
            <li key={item.id} className="max-w-full">
              <a
                href={`/api/tickets/${ticketId}/attachments/${item.id}`}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-md border"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/tickets/${ticketId}/attachments/${item.id}`}
                  alt={item.fileName}
                  className="h-24 w-24 max-w-full object-cover sm:h-28 sm:w-28"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}