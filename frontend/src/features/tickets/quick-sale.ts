export const QUICK_SALE_HREF = "/tickets/sale";

export type SaleTicketType = "SALE_PRODUCT" | "SALE_SOFTWARE";

export type SaleLineInput = {
  productId: string;
  qty: string;
};

export type BuildSalePlanInput = {
  customerId: string;
  ticketType: SaleTicketType;
  lines: SaleLineInput[];
  paymentAmount: string;
};

export type SalePlanCall = {
  method: "POST";
  path: string;
  body: Record<string, unknown>;
};

export function walkInCustomerBody() {
  return {
    name: "Walk-in",
    customerType: "WALK_IN" as const,
    phonePrimary: "",
  };
}

export function ticketHref(ticketId: string): string {
  return `/tickets/${ticketId}`;
}

export function invoiceHref(ticketId: string): string {
  return `/print/tickets/${ticketId}/invoice`;
}

/** True when trimmed cash amount should trigger a payment POST (string check, no JS number). */
export function includesPaymentAmount(amount: string): boolean {
  const trimmed = amount.trim();
  if (!trimmed) return false;
  const digits = trimmed.replace(/[^\d.]/g, "");
  return /[1-9]/.test(digits);
}

export function buildSalePlan(input: BuildSalePlanInput): SalePlanCall[] {
  const calls: SalePlanCall[] = [
    {
      method: "POST",
      path: "/api/tickets",
      body: {
        customerId: input.customerId,
        ticketType: input.ticketType,
        title: "Counter sale",
      },
    },
  ];

  for (const line of input.lines) {
    calls.push({
      method: "POST",
      path: "/api/tickets/:id/parts",
      body: {
        productId: line.productId,
        qty: line.qty,
      },
    });
  }

  if (includesPaymentAmount(input.paymentAmount)) {
    calls.push({
      method: "POST",
      path: "/api/tickets/:id/payments",
      body: {
        method: "CASH",
        amount: input.paymentAmount.trim(),
      },
    });
  }

  return calls;
}