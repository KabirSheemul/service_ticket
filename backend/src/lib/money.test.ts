import { describe, expect, it } from "vitest";

import { mul, recalculateTicketMoney, round2 } from "./money";

describe("recalculateTicketMoney", () => {
  it("marks a partial payment", () => {
    const result = recalculateTicketMoney({
      items: [{ lineTotal: "100.00" }],
      discount: "0.00",
      payments: [{ amount: "40.00", type: "PAYMENT" }],
    });

    expect(result.paymentStatus).toBe("PARTIALLY_PAID");
    expect(result.netPayable.toFixed(2)).toBe("100.00");
    expect(result.paidTotal.toFixed(2)).toBe("40.00");
    expect(result.dueTotal.toFixed(2)).toBe("60.00");
  });

  it("ignores voided payments and refunds", () => {
    const result = recalculateTicketMoney({
      items: [{ lineTotal: "100.00" }],
      discount: "0.00",
      payments: [
        { amount: "100.00", type: "PAYMENT", voided: true },
        { amount: "40.00", type: "PAYMENT", voided: false },
        { amount: "40.00", type: "REFUND", voided: true },
      ],
    });

    expect(result.paymentStatus).toBe("PARTIALLY_PAID");
    expect(result.paidTotal.toFixed(2)).toBe("40.00");
    expect(result.refundTotal.toFixed(2)).toBe("0.00");
    expect(result.dueTotal.toFixed(2)).toBe("60.00");
  });

  it("marks a full refund", () => {
    const result = recalculateTicketMoney({
      items: [{ lineTotal: "80.00" }],
      discount: "0.00",
      payments: [
        { amount: "80.00", type: "PAYMENT" },
        { amount: "80.00", type: "REFUND" },
      ],
    });

    expect(result.paymentStatus).toBe("REFUNDED");
    expect(result.paidTotal.toFixed(2)).toBe("80.00");
    expect(result.refundTotal.toFixed(2)).toBe("80.00");
    expect(result.dueTotal.toFixed(2)).toBe("80.00");
  });

  it("marks a partial refund", () => {
    const result = recalculateTicketMoney({
      items: [{ lineTotal: "80.00" }],
      discount: "0.00",
      payments: [
        { amount: "80.00", type: "PAYMENT" },
        { amount: "30.00", type: "REFUND" },
      ],
    });

    expect(result.paymentStatus).toBe("PARTIALLY_REFUNDED");
    expect(result.paidTotal.toFixed(2)).toBe("80.00");
    expect(result.refundTotal.toFixed(2)).toBe("30.00");
    expect(result.dueTotal.toFixed(2)).toBe("30.00");
  });

  it("subtracts a discount and stays unpaid", () => {
    const result = recalculateTicketMoney({
      items: [{ lineTotal: "100.00" }, { lineTotal: "50.00" }],
      discount: "20.00",
      payments: [],
    });

    expect(result.subtotal.toFixed(2)).toBe("150.00");
    expect(result.discount.toFixed(2)).toBe("20.00");
    expect(result.netPayable.toFixed(2)).toBe("130.00");
    expect(result.paidTotal.toFixed(2)).toBe("0.00");
    expect(result.dueTotal.toFixed(2)).toBe("130.00");
    expect(result.paymentStatus).toBe("UNPAID");
  });
});

describe("round2", () => {
  it("rounds half up to two decimal places", () => {
    expect(round2(mul("1.005", "1")).toFixed(2)).toBe("1.01");
  });
});
