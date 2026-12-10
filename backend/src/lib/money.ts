import { Prisma } from "@prisma/client";

type MoneyInput = Prisma.Decimal | number | string;

export type TicketPaymentStatus =
  | "UNPAID"
  | "PARTIALLY_PAID"
  | "PAID"
  | "REFUNDED"
  | "PARTIALLY_REFUNDED";

export function dec(value: MoneyInput): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

export function add(a: MoneyInput, b: MoneyInput): Prisma.Decimal {
  return dec(a).plus(dec(b));
}

export function sub(a: MoneyInput, b: MoneyInput): Prisma.Decimal {
  return dec(a).minus(dec(b));
}

export function mul(a: MoneyInput, b: MoneyInput): Prisma.Decimal {
  return dec(a).times(dec(b));
}

export function round2(value: MoneyInput): Prisma.Decimal {
  return dec(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function recalculateTicketMoney(input: {
  items: { lineTotal: MoneyInput }[];
  discount: MoneyInput;
  payments: { amount: MoneyInput; type: "PAYMENT" | "REFUND"; voided?: boolean }[];
}): {
  subtotal: Prisma.Decimal;
  discount: Prisma.Decimal;
  netPayable: Prisma.Decimal;
  paidTotal: Prisma.Decimal;
  refundTotal: Prisma.Decimal;
  dueTotal: Prisma.Decimal;
  paymentStatus: TicketPaymentStatus;
} {
  const subtotal = round2(
    input.items.reduce((sum, item) => add(sum, item.lineTotal), dec(0)),
  );
  const discount = round2(input.discount);
  const netPayable = round2(sub(subtotal, discount));

  let paidTotal = dec(0);
  let refundTotal = dec(0);
  for (const payment of input.payments) {
    if (payment.voided) continue;
    if (payment.type === "REFUND") refundTotal = add(refundTotal, payment.amount);
    else paidTotal = add(paidTotal, payment.amount);
  }
  paidTotal = round2(paidTotal);
  refundTotal = round2(refundTotal);
  const dueTotal = round2(add(sub(netPayable, paidTotal), refundTotal));

  let paymentStatus: TicketPaymentStatus;
  if (refundTotal.gt(0) && refundTotal.gte(paidTotal)) paymentStatus = "REFUNDED";
  else if (refundTotal.gt(0)) paymentStatus = "PARTIALLY_REFUNDED";
  else if (dueTotal.lte(0)) paymentStatus = "PAID";
  else if (paidTotal.gt(0)) paymentStatus = "PARTIALLY_PAID";
  else paymentStatus = "UNPAID";

  return {
    subtotal,
    discount,
    netPayable,
    paidTotal,
    refundTotal,
    dueTotal,
    paymentStatus,
  };
}
