"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type ApiErrorBody } from "@/lib/api";

const PRIORITIES = ["LOW", "NORMAL", "HIGH", "RUSH"] as const;

type TicketSlice = {
  priority: string;
  version: number;
  tags: string[];
};

type Comment = {
  id: string;
  body: string;
  isInternal: boolean;
};

type TagSuggestion = { id: string; label: string; color: string };

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "error" in err) {
    return (err as ApiErrorBody).error.message;
  }
  return fallback;
}

export function TagsComments() {
  const params = useParams();
  const ticketId = typeof params.id === "string" ? params.id : "";

  const [ticket, setTicket] = useState<TicketSlice | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [suggestions, setSuggestions] = useState<TagSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [commentBody, setCommentBody] = useState("");
  const [customerNote, setCustomerNote] = useState(false);
  const [posting, setPosting] = useState(false);

  const [tagDraft, setTagDraft] = useState("");
  const [savingTags, setSavingTags] = useState(false);
  const [prioritySaving, setPrioritySaving] = useState(false);

  const load = useCallback(async () => {
    if (!ticketId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [ticketData, commentData, tagData] = await Promise.all([
        api<TicketSlice>(`/api/tickets/${ticketId}`),
        api<{ comments: Comment[] }>(`/api/tickets/${ticketId}/comments`),
        api<{ suggestions: TagSuggestion[] }>(`/api/tickets/${ticketId}/tags`),
      ]);
      setTicket({
        priority: ticketData.priority,
        version: ticketData.version,
        tags: ticketData.tags,
      });
      setComments(commentData.comments);
      setSuggestions(tagData.suggestions);
    } catch (err) {
      setError(errorMessage(err, "Could not load tags and comments"));
      setTicket(null);
      setComments([]);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onPriorityChange(value: string) {
    if (!ticket || !ticketId) return;
    setPrioritySaving(true);
    setError(null);
    try {
      const updated = await api<TicketSlice>(`/api/tickets/${ticketId}`, {
        method: "PATCH",
        body: { priority: value, version: ticket.version },
      } as unknown as Parameters<typeof api>[1]);
      setTicket((prev) =>
        prev
          ? { ...prev, priority: updated.priority, version: updated.version }
          : prev,
      );
    } catch (err) {
      setError(errorMessage(err, "Could not update priority"));
    } finally {
      setPrioritySaving(false);
    }
  }

  async function saveTags(nextTags: string[]) {
    if (!ticketId) return;
    setSavingTags(true);
    setError(null);
    try {
      const result = await api<{ tags: string[] }>(
        `/api/tickets/${ticketId}/tags`,
        {
          method: "PUT",
          body: { tags: nextTags },
        } as unknown as Parameters<typeof api>[1],
      );
      setTicket((prev) => (prev ? { ...prev, tags: result.tags } : prev));
    } catch (err) {
      setError(errorMessage(err, "Could not save tags"));
    } finally {
      setSavingTags(false);
    }
  }

  function addTagFromDraft() {
    if (!ticket || tagDraft.trim() === "") return;
    const token = tagDraft.trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (ticket.tags.includes(token)) {
      setTagDraft("");
      return;
    }
    void saveTags([...ticket.tags, tagDraft]);
    setTagDraft("");
  }

  function removeTag(tag: string) {
    if (!ticket) return;
    void saveTags(ticket.tags.filter((row) => row !== tag));
  }

  async function postComment() {
    if (!ticketId || commentBody.trim() === "") return;
    setPosting(true);
    setError(null);
    try {
      await api<Comment>(`/api/tickets/${ticketId}/comments`, {
        method: "POST",
        body: { body: commentBody, isInternal: !customerNote },
      } as unknown as Parameters<typeof api>[1]);
      setCommentBody("");
      setCustomerNote(false);
      const listed = await api<{ comments: Comment[] }>(
        `/api/tickets/${ticketId}/comments`,
      );
      setComments(listed.comments);
    } catch (err) {
      setError(errorMessage(err, "Could not add note"));
    } finally {
      setPosting(false);
    }
  }

  return (
    <section className="flex min-w-0 max-w-full flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Label className="text-base">Priority</Label>
        {ticket ? (
          <Select
            value={ticket.priority}
            onValueChange={(value) => {
              if (value) void onPriorityChange(value);
            }}
            disabled={prioritySaving}
          >
            <SelectTrigger className="w-full sm:max-w-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((level) => (
                <SelectItem key={level} value={level}>
                  {level}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : loading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3">
        <Label className="text-base">Tags</Label>
        {ticket && ticket.tags.length > 0 ? (
          <CaseLabels tags={ticket.tags} onRemove={removeTag} saving={savingTags} />
        ) : !loading ? (
          <p className="text-muted-foreground text-sm">No tags yet.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {suggestions.map((row) => (
            <Button
              key={row.id}
              type="button"
              variant="outline"
              size="sm"
              disabled={savingTags || !ticket}
              onClick={() => {
                if (!ticket) return;
                const tag = row.label.trim().toLowerCase().replace(/[\s_]+/g, "-");
                if (ticket.tags.includes(tag)) return;
                void saveTags([...ticket.tags, row.label]);
              }}
            >
              {row.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            value={tagDraft}
            onChange={(event) => setTagDraft(event.target.value)}
            placeholder="Add a tag"
            className="max-w-xs"
            disabled={savingTags || !ticket}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTagFromDraft();
              }
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={savingTags || !ticket || tagDraft.trim() === ""}
            onClick={() => addTagFromDraft()}
          >
            {savingTags ? "Saving…" : "Add tag"}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Label className="text-base">Notes</Label>
        {loading ? (
          <p className="text-muted-foreground text-sm">Loading notes…</p>
        ) : comments.length === 0 ? (
          <p className="text-muted-foreground text-sm">No notes yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {comments.map((comment) => (
              <li
                key={comment.id}
                className={`rounded-md border p-3 text-sm ${
                  comment.isInternal
                    ? "border-muted bg-muted/40"
                    : "border-primary/30 bg-primary/5"
                }`}
              >
                <p className="text-muted-foreground mb-1 text-xs font-medium">
                  {comment.isInternal
                    ? "Internal — not printed"
                    : "Customer note"}
                </p>
                <p className="whitespace-pre-wrap">{comment.body}</p>
              </li>
            ))}
          </ul>
        )}

        <Textarea
          value={commentBody}
          onChange={(event) => setCommentBody(event.target.value)}
          placeholder="Write a note"
          rows={3}
          disabled={posting || !ticketId}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="customer-note"
            checked={customerNote}
            onCheckedChange={(checked) => setCustomerNote(checked === true)}
            disabled={posting}
          />
          <Label htmlFor="customer-note" className="font-normal">
            Customer note (visible to customer on slips later)
          </Label>
        </div>
        <Button
          type="button"
          size="sm"
          className="w-fit"
          disabled={posting || commentBody.trim() === "" || !ticketId}
          onClick={() => void postComment()}
        >
          {posting ? "Saving…" : "Add note"}
        </Button>
      </div>

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function CaseLabels({
  tags,
  onRemove,
  saving,
}: {
  tags: string[];
  onRemove: (tag: string) => void;
  saving: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {tags.map((tag) => (
        <Badge key={tag} variant="secondary" className="gap-1 pr-1">
          {tag}
          <button
            type="button"
            className="hover:bg-muted rounded px-1 text-xs leading-none"
            disabled={saving}
            aria-label={`Remove ${tag}`}
            onClick={() => onRemove(tag)}
          >
            ×
          </button>
        </Badge>
      ))}
    </div>
  );
}