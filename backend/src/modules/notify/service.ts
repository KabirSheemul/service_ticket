import type { Prisma } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { can, type Role } from "../../lib/rbac.js";
import { getShopProfile } from "../settings/service.js";
import { getTicket } from "../tickets/service.js";
import { buildWaUrl } from "./phone.js";
import type { UpdateMessageTemplatesBody } from "./schemas.js";
import {
  DEFAULT_TEMPLATES,
  renderTemplate,
  type TemplateKey,
  TEMPLATE_KEYS,
} from "./template.js";

const DHAKA_TZ = "Asia/Dhaka";
const MISSING_PHONE = "This customer has no phone number.";

export type MessageTemplatesDto = Record<TemplateKey, string>;

function templatesFromJson(value: unknown): Partial<Record<TemplateKey, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const record = value as Record<string, unknown>;
  const out: Partial<Record<TemplateKey, string>> = {};
  for (const key of TEMPLATE_KEYS) {
    const item = record[key];
    if (typeof item === "string") {
      out[key] = item;
    }
  }
  return out;
}

function mergeTemplates(stored: unknown): MessageTemplatesDto {
  const overrides = templatesFromJson(stored);
  return {
    received: overrides.received ?? DEFAULT_TEMPLATES.received,
    estimate: overrides.estimate ?? DEFAULT_TEMPLATES.estimate,
    ready: overrides.ready ?? DEFAULT_TEMPLATES.ready,
    overdue: overrides.overdue ?? DEFAULT_TEMPLATES.overdue,
  };
}

function templatesSnapshot(templates: MessageTemplatesDto): Prisma.InputJsonObject {
  return { ...templates };
}

function formatDevice(brandName: string | null, modelName: string | null): string {
  const parts = [brandName, modelName].filter((part) => part != null && part.trim() !== "");
  return parts.length > 0 ? parts.join(" ") : "—";
}

function formatPromiseDhaka(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: DHAKA_TZ,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export async function getMessageTemplates(shopId: string): Promise<MessageTemplatesDto> {
  const row = await db.shopSettings.findUnique({ where: { shopId } });
  return mergeTemplates(row?.messageTemplates);
}

export async function updateMessageTemplates(
  actor: SessionPayload,
  input: UpdateMessageTemplatesBody,
): Promise<MessageTemplatesDto> {
  if (!can(actor.user.role as Role, "settings.manage_limited")) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }

  const shopId = actor.shop.id;
  const existingRow = await db.shopSettings.findUnique({ where: { shopId } });
  const before = mergeTemplates(existingRow?.messageTemplates);

  const row = await db.$transaction(async (tx) => {
    const previousJson = templatesFromJson(existingRow?.messageTemplates);
    const nextJson: Record<string, string> = { ...previousJson };
    for (const key of TEMPLATE_KEYS) {
      const value = input[key];
      if (value !== undefined) {
        nextJson[key] = value;
      }
    }

    const updated = await tx.shopSettings.upsert({
      where: { shopId },
      create: {
        shopId,
        messageTemplates: nextJson,
      },
      update: {
        messageTemplates: nextJson,
      },
    });

    const after = mergeTemplates(updated.messageTemplates);
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SETTINGS_CHANGED",
      entityType: "shop_settings",
      entityId: shopId,
      before: templatesSnapshot(before),
      after: templatesSnapshot(after),
    });
    return updated;
  });

  return mergeTemplates(row.messageTemplates);
}

export async function getTicketWhatsApp(
  actor: SessionPayload,
  ticketId: string,
  templateKey: TemplateKey,
): Promise<{ url: string | null; text: string; reason?: string }> {
  const ticket = await getTicket(actor.shop.id, ticketId, actor);
  const shop = await getShopProfile(actor.shop.id);
  const templates = await getMessageTemplates(actor.shop.id);

  const text = renderTemplate(templates[templateKey], {
    customer: ticket.customerName,
    ticket: ticket.ticketNo,
    claim: ticket.claimCode,
    device: formatDevice(ticket.brandName, ticket.modelName),
    due: ticket.dueTotal,
    promise: formatPromiseDhaka(ticket.promisedAt),
    shop: shop.name,
    phone: shop.phone ?? "",
  });

  const url = buildWaUrl(ticket.phonePrimary, text);
  if (!url) {
    return { url: null, text, reason: MISSING_PHONE };
  }
  return { url, text };
}