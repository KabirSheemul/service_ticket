import { describe, expect, it } from "vitest";

import {
  QUICK_SALE_HREF,
  buildSalePlan,
  invoiceHref,
  ticketHref,
  walkInCustomerBody,
} from "../../src/features/tickets/quick-sale";

const customerId = "00000000-0000-4000-8000-0000000000aa";
const productA = "00000000-0000-4000-8000-000000000001";
const productB = "00000000-0000-4000-8000-000000000002";
const ticketId = "00000000-0000-4000-8000-0000000000bb";

describe("walkInCustomerBody", () => {
  it("uses Walk-in WALK_IN with empty phone", () => {
    expect(walkInCustomerBody()).toEqual({
      name: "Walk-in",
      customerType: "WALK_IN",
      phonePrimary: "",
    });
  });
});

describe("quick sale hrefs", () => {
  it("exposes sale, ticket, and invoice paths", () => {
    expect(QUICK_SALE_HREF).toBe("/tickets/sale");
    expect(ticketHref(ticketId)).toBe(`/tickets/${ticketId}`);
    expect(invoiceHref(ticketId)).toBe(`/print/tickets/${ticketId}/invoice`);
  });
});

describe("buildSalePlan", () => {
  it("two SKUs and cash: create, two parts, one CASH payment", () => {
    const plan = buildSalePlan({
      customerId,
      ticketType: "SALE_PRODUCT",
      lines: [
        { productId: productA, qty: "1.00" },
        { productId: productB, qty: "1.00" },
      ],
      paymentAmount: "250.00",
    });

    expect(plan).toHaveLength(4);
    expect(plan[0]).toEqual({
      method: "POST",
      path: "/api/tickets",
      body: {
        customerId,
        ticketType: "SALE_PRODUCT",
        title: "Counter sale",
      },
    });
    expect(plan[0].body).not.toHaveProperty("imei");
    expect(plan[0].body).not.toHaveProperty("brand");
    expect(plan[0].body).not.toHaveProperty("model");

    expect(plan[1]).toMatchObject({
      method: "POST",
      path: "/api/tickets/:id/parts",
      body: { productId: productA, qty: "1.00" },
    });
    expect(plan[1].body).not.toHaveProperty("unitPrice");

    expect(plan[2]).toMatchObject({
      method: "POST",
      path: "/api/tickets/:id/parts",
      body: { productId: productB, qty: "1.00" },
    });
    expect(plan[2].body).not.toHaveProperty("unitPrice");

    expect(plan[3]).toEqual({
      method: "POST",
      path: "/api/tickets/:id/payments",
      body: { method: "CASH", amount: "250.00" },
    });
  });

  it.each(["0", "0.00", ""])("omits payment for amount %j", (paymentAmount) => {
    const plan = buildSalePlan({
      customerId,
      ticketType: "SALE_SOFTWARE",
      lines: [{ productId: productA, qty: "1.00" }],
      paymentAmount,
    });

    expect(plan).toHaveLength(2);
    expect(plan[0].body.ticketType).toBe("SALE_SOFTWARE");
    expect(plan.some((step) => step.path.includes("/payments"))).toBe(false);
  });
});