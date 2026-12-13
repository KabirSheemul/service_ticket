import crypto from "node:crypto";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { localStorage } from "../../lib/storage.js";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

export type AttachmentMeta = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

export type ParsedUpload = {
  fileName: string;
  mimeType: string;
  body: Buffer;
};

function normalizeMime(mimeType: string): string {
  return mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
}

function splitMultipartParts(payload: Buffer, boundary: string): Buffer[] {
  const marker = Buffer.from(`--${boundary}`, "utf8");
  const parts: Buffer[] = [];
  let cursor = 0;

  while (cursor < payload.length) {
    const start = payload.indexOf(marker, cursor);
    if (start === -1) break;

    let partStart = start + marker.length;
    if (payload[partStart] === 0x2d && payload[partStart + 1] === 0x2d) break;
    if (payload[partStart] === 0x0d && payload[partStart + 1] === 0x0a) {
      partStart += 2;
    }

    const next = payload.indexOf(marker, partStart);
    if (next === -1) break;

    let partEnd = next;
    if (
      partEnd >= 2 &&
      payload[partEnd - 2] === 0x0d &&
      payload[partEnd - 1] === 0x0a
    ) {
      partEnd -= 2;
    }

    if (partEnd > partStart) {
      parts.push(payload.subarray(partStart, partEnd));
    }
    cursor = next;
  }

  return parts;
}

export function parseMultipartFile(
  payload: Buffer,
  contentType: string,
): ParsedUpload {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary) {
    fail("VALIDATION", "Invalid multipart request", 400);
  }

  for (const part of splitMultipartParts(payload, boundary)) {
    const headerEnd = part.indexOf(Buffer.from("\r\n\r\n", "utf8"));
    if (headerEnd === -1) continue;

    const headers = part.subarray(0, headerEnd).toString("utf8");
    if (!/name="file"/i.test(headers)) continue;

    const filenameMatch = /filename="([^"]*)"/i.exec(headers);
    const mimeMatch = /content-type:\s*([^\r\n]+)/i.exec(headers);
    const body = part.subarray(headerEnd + 4);

    return {
      fileName: filenameMatch?.[1] || "upload",
      mimeType: mimeMatch?.[1]?.trim() || "application/octet-stream",
      body,
    };
  }

  fail("VALIDATION", "File is required", 400);
}

function validateUpload(fileName: string, mimeType: string, body: Buffer): string {
  const mime = normalizeMime(mimeType);
  if (!ALLOWED_MIME.has(mime) || body.length === 0 || body.length > MAX_BYTES) {
    fail(
      "VALIDATION",
      "Only JPEG, PNG, and WebP images up to 5 MB are allowed",
      400,
    );
  }
  if (!fileName.trim()) {
    fail("VALIDATION", "File is required", 400);
  }
  return mime;
}

async function assertTicket(shopId: string, ticketId: string): Promise<void> {
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, shopId, deletedAt: null },
    select: { id: true },
  });
  if (!ticket) {
    fail("NOT_FOUND", "Ticket not found", 404);
  }
}

export async function listTicketAttachments(
  shopId: string,
  ticketId: string,
): Promise<{ attachments: AttachmentMeta[] }> {
  await assertTicket(shopId, ticketId);
  const rows = await db.ticketAttachment.findMany({
    where: { ticketId },
    orderBy: { createdAt: "asc" },
  });

  return {
    attachments: rows.map((row) => ({
      id: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType ?? "application/octet-stream",
      sizeBytes: row.sizeBytes ?? 0,
    })),
  };
}

export async function addTicketAttachment(
  actor: SessionPayload,
  ticketId: string,
  upload: ParsedUpload,
): Promise<{ attachment: AttachmentMeta }> {
  await assertTicket(actor.shop.id, ticketId);
  const mime = validateUpload(upload.fileName, upload.mimeType, upload.body);
  const fileKey = `tickets/${ticketId}/${crypto.randomUUID()}`;
  const storage = localStorage();

  await storage.put(fileKey, upload.body);

  try {
    const row = await db.$transaction(async (tx) => {
      const attachment = await tx.ticketAttachment.create({
        data: {
          ticketId,
          fileKey,
          fileName: upload.fileName,
          mimeType: mime,
          sizeBytes: upload.body.length,
          uploadedById: actor.user.id,
        },
      });

      await writeAudit(tx, {
        shopId: actor.shop.id,
        actorUserId: actor.user.id,
        action: "TICKET_ATTACHMENT_ADDED",
        entityType: "ticket_attachment",
        entityId: attachment.id,
        ticketId,
        after: {
          fileName: upload.fileName,
          mimeType: mime,
          sizeBytes: upload.body.length,
        },
      });

      return attachment;
    });

    return {
      attachment: {
        id: row.id,
        fileName: row.fileName,
        mimeType: mime,
        sizeBytes: upload.body.length,
      },
    };
  } catch (error) {
    await storage.delete(fileKey);
    throw error;
  }
}

export async function getTicketAttachmentFile(
  shopId: string,
  ticketId: string,
  attachmentId: string,
): Promise<{ mimeType: string; body: Buffer }> {
  await assertTicket(shopId, ticketId);
  const row = await db.ticketAttachment.findFirst({
    where: { id: attachmentId, ticketId },
  });
  if (!row) {
    fail("NOT_FOUND", "Attachment not found", 404);
  }

  const body = await localStorage().get(row.fileKey);
  return {
    mimeType: row.mimeType ?? "application/octet-stream",
    body,
  };
}