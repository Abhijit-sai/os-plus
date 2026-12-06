import type { GstTreatment } from "@/types/database";

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export type DiscountMode = "amount" | "percent";

export function readDiscount(data: FormData, name: "itemDiscount" | "orderDiscount", suffix = "") {
  const value = Number(data.get(name + "Value" + suffix) ?? data.get(name + "Amount" + suffix) ?? 0);
  const mode = data.get(name + "Mode" + suffix) === "percent" ? "percent" : "amount";
  return { value, mode } as const;
}

export function discountAmount(base: number, value: number, mode: DiscountMode) {
  return roundMoney(mode === "percent" ? base * value / 100 : value);
}

export function validDiscount(base: number, value: number, mode: DiscountMode) {
  return Number.isFinite(value) && value >= 0 &&
    value <= (mode === "percent" ? 100 : roundMoney(base));
}

export function allocateOrderDiscount(lineBalances: number[], discount: number) {
  const cents = lineBalances.map((amount) => Math.round(roundMoney(amount) * 100));
  const total = cents.reduce((sum, value) => sum + value, 0);
  if (!total || !discount) return cents.map(() => 0);
  const target = Math.round(roundMoney(discount) * 100);
  const shares = cents.map((amount, index) => {
    const share = target * amount / total;
    return { index, cents: Math.floor(share), remainder: share % 1 };
  });
  const undistributed = target - shares.reduce((sum, share) => sum + share.cents, 0);
  for (const share of [...shares].sort((a, b) => b.remainder - a.remainder).slice(0, undistributed)) {
    share.cents++;
  }
  return shares.map((share) => share.cents / 100);
}

export function calculateOrderTotals({
  items,
  gstRate,
  gstTreatment,
  payment,
  orderDiscount = 0,
}: {
  items: { quantity: number; unitPrice: number; discountAmount: number }[];
  gstRate: number;
  gstTreatment: GstTreatment;
  payment: number;
  orderDiscount?: number;
}) {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0));
  const itemDiscount = roundMoney(items.reduce((sum, item) => sum + item.discountAmount, 0));
  const discountAmount = roundMoney(itemDiscount + orderDiscount);
  const baseAmount = Math.max(subtotal - discountAmount, 0);
  let totalAmount = roundMoney(baseAmount);
  let taxableAmount = 0;
  let gstAmount = 0;

  if (baseAmount > 0 && gstRate > 0) {
    if (gstTreatment === "taxable_exclusive") {
      taxableAmount = totalAmount;
      gstAmount = roundMoney((taxableAmount * gstRate) / 100);
      totalAmount = roundMoney(taxableAmount + gstAmount);
    } else if (gstTreatment === "taxable_inclusive") {
      taxableAmount = roundMoney(totalAmount / (1 + gstRate / 100));
      gstAmount = roundMoney(totalAmount - taxableAmount);
    }
  }

  const amountPaid = Math.min(payment, totalAmount);
  return { subtotal, itemDiscount, orderDiscount, discountAmount, totalAmount, taxableAmount, gstAmount, amountPaid, balance: roundMoney(totalAmount - amountPaid) };
}
