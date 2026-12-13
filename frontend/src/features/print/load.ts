import { api, type ApiErrorBody } from "@/lib/api";

import { type ClaimSlipModel } from "./claim-slip";
import { type InvoiceLine, type InvoicePayment, type InvoiceSlipModel } from "./invoice-slip";
import {
  advanceTotal,
  canReadTicket,
  formatPromisedAt,
  loginPath,
  type PrintPaymentRow,
} from "./model";

type SessionResponse = {
  shop: { id: string; name: string };
  permissions: string[];
};

type TicketResponse = {
  ticketNo: string;
  claimCode: string;
  customerName: string;
  phonePrimary: string | null;
  brandName: string | null;
  modelName: string | null;
  imei1: string | null;
  title: string;
  promisedAt: string | null;
};

type ProfileResponse = {
  name: string;
  phone: string | null;
  slipFooterEn: string | null;
  slipFooterBn: string | null;
};

type PaymentsResponse = {
  payments: PrintPaymentRow[];
};

type ItemsResponse = {
  items: InvoiceLine[];
  dueTotal: string;
};

function isApiError(err: unknown): err is ApiErrorBody {
  return Boolean(err && typeof err === "object" && "error" in err);
}

export type PrintLoadResult<T> =
  | { ok: true; model: T }
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; message: string };

async function loadSession(fromPath: string): Promise<
  | { ok: true; session: SessionResponse }
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; message: string }
> {
  try {
    const session = await api<SessionResponse>("/api/auth/session");
    if (!canReadTicket(session.permissions)) {
      return { ok: false, unauthorized: false, message: "You do not have permission to print tickets." };
    }
    return { ok: true, session };
  } catch (err) {
    if (isApiError(err) && err.error.code === "UNAUTHORIZED") {
      if (typeof window !== "undefined") {
        window.location.replace(loginPath(fromPath));
      }
      return { ok: false, unauthorized: true };
    }
    return {
      ok: false,
      unauthorized: false,
      message: isApiError(err) ? err.error.message : "Failed to load session.",
    };
  }
}

async function loadProfile(
  session: SessionResponse,
): Promise<{ shopName: string; shopPhone: string; footerBn: string; footerEn: string | null }> {
  try {
    const profile = await api<ProfileResponse>("/api/settings/profile");
    return {
      shopName: profile.name,
      shopPhone: profile.phone ?? "",
      footerBn: profile.slipFooterBn ?? "",
      footerEn: profile.slipFooterEn,
    };
  } catch (err) {
    if (isApiError(err) && err.error.code === "FORBIDDEN") {
      return {
        shopName: session.shop.name,
        shopPhone: "",
        footerBn: "",
        footerEn: null,
      };
    }
    return {
      shopName: session.shop.name,
      shopPhone: "",
      footerBn: "",
      footerEn: null,
    };
  }
}

export async function loadClaimSlipModel(
  ticketId: string,
  fromPath: string,
): Promise<PrintLoadResult<ClaimSlipModel>> {
  const sessionResult = await loadSession(fromPath);
  if (!sessionResult.ok) {
    return sessionResult.unauthorized
      ? { ok: false, unauthorized: true }
      : { ok: false, unauthorized: false, message: sessionResult.message };
  }

  try {
    const [ticket, payments, profile] = await Promise.all([
      api<TicketResponse>(`/api/tickets/${ticketId}`),
      api<PaymentsResponse>(`/api/tickets/${ticketId}/payments`),
      loadProfile(sessionResult.session),
    ]);

    return {
      ok: true,
      model: {
        shopName: profile.shopName,
        shopPhone: profile.shopPhone,
        ticketNo: ticket.ticketNo,
        claimCode: ticket.claimCode,
        customerName: ticket.customerName,
        customerPhone: ticket.phonePrimary ?? "",
        brandName: ticket.brandName ?? "",
        modelName: ticket.modelName ?? "",
        imei: ticket.imei1 ?? "",
        title: ticket.title,
        promisedLabel: formatPromisedAt(ticket.promisedAt),
        advance: advanceTotal(payments.payments),
        footerBn: profile.footerBn,
        footerEn: profile.footerEn,
      },
    };
  } catch (err) {
    if (isApiError(err) && err.error.code === "UNAUTHORIZED") {
      if (typeof window !== "undefined") {
        window.location.replace(loginPath(fromPath));
      }
      return { ok: false, unauthorized: true };
    }
    return {
      ok: false,
      unauthorized: false,
      message: isApiError(err) ? err.error.message : "Failed to load ticket.",
    };
  }
}

export async function loadInvoiceSlipModel(
  ticketId: string,
  fromPath: string,
): Promise<PrintLoadResult<InvoiceSlipModel>> {
  const sessionResult = await loadSession(fromPath);
  if (!sessionResult.ok) {
    return sessionResult.unauthorized
      ? { ok: false, unauthorized: true }
      : { ok: false, unauthorized: false, message: sessionResult.message };
  }

  try {
    const itemsSnapshot = await api<ItemsResponse>(`/api/tickets/${ticketId}/items`);
    const payments = await api<PaymentsResponse>(`/api/tickets/${ticketId}/payments`);

    return {
      ok: true,
      model: {
        items: itemsSnapshot.items.map((item) => ({
          description: item.description,
          lineTotal: item.lineTotal,
          unitCost: item.unitCost,
        })),
        payments: payments.payments as InvoicePayment[],
        dueTotal: itemsSnapshot.dueTotal,
      },
    };
  } catch (err) {
    if (isApiError(err) && err.error.code === "UNAUTHORIZED") {
      if (typeof window !== "undefined") {
        window.location.replace(loginPath(fromPath));
      }
      return { ok: false, unauthorized: true };
    }
    return {
      ok: false,
      unauthorized: false,
      message: isApiError(err) ? err.error.message : "Failed to load ticket.",
    };
  }
}