import { maxTransferRedemptionPoints } from "./loyalty";
import { calculateQuote, QuoteError, type Coupon } from "./pricing";

type Items = Parameters<typeof calculateQuote>[0];

function pricingCredit(points: number): Coupon {
  return {
    id: `loyalty-${points}`, code: "", type: "fixed", value: points * 10,
    minimum_purchase: 0, expires_at: null, usage_limit: null, is_active: true,
    archived: false, combinable_con_transferencia: true, updated_at: "",
  };
}

export function quoteLoyaltyRedemption(
  items: Items, percentages: Record<string, number>, balance: number, requested: number,
) {
  const { subtotal } = calculateQuote(items, null, false, {}, null, null);
  const maxPercent = subtotal < 60_000 ? 15 : 18;
  let maximum = maxTransferRedemptionPoints(subtotal, balance);
  while (maximum > 0) {
    const { discount } = calculateQuote(items, pricingCredit(maximum), true, percentages, null, null);
    if (Math.round(discount * 100) * 100 <= Math.round(subtotal * 100) * maxPercent) break;
    maximum -= 100;
  }
  if (requested > maximum) throw new QuoteError("El saldo o el monto de compra cambió. Volvé a elegir cuántos puntos usar.");
  return { maximum, credit: requested ? pricingCredit(requested) : null };
}
