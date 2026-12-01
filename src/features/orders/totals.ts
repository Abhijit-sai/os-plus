import type { GstTreatment } from "@/types/database";

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateOrderTotals({
  items,
  gstRate,
  gstTreatment,
  payment,
}: {
  items: { quantity: number; unitPrice: number; discountAmount: number }[];
  gstRate: number;
  gstTreatment: GstTreatment;
  payment: number;
}) {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0));
  const discountAmount = roundMoney(items.reduce((sum, item) => sum + item.discountAmount, 0));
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
  return { subtotal, discountAmount, totalAmount, taxableAmount, gstAmount, amountPaid, balance: roundMoney(totalAmount - amountPaid) };
}
