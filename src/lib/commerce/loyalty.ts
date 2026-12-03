export const PURCHASE_POINTS_STEP_CENTS = 22_000;
export const PRODUCT_REWARD_LEVELS = [1100, 1600, 2200, 2700, 3300] as const;
export const ORDER_GIFT_THRESHOLDS = [45_000, 88_000] as const;

export function remainingForThreshold(subtotal: number, threshold: number) {
  return Math.max(0, Math.round(threshold * 100) - Math.round(subtotal * 100)) / 100;
}

export function purchasePoints(netProducts: number, transferDiscount: number) {
  return Math.floor(remainingForThreshold(transferDiscount, netProducts) * 100 / PURCHASE_POINTS_STEP_CENTS);
}

export type OrderGiftThreshold = typeof ORDER_GIFT_THRESHOLDS[number];

export function orderGiftProgress(netProducts: number, configuredLevels: readonly OrderGiftThreshold[]) {
  const levels = ORDER_GIFT_THRESHOLDS.filter(level => configuredLevels.includes(level));
  const reached = levels.filter(level => remainingForThreshold(netProducts, level) === 0).pop() ?? null;
  const next = levels.find(level => remainingForThreshold(netProducts, level) > 0) ?? null;
  return { reached, next, missing: next === null ? 0 : remainingForThreshold(netProducts, next) };
}

// This is the transfer policy agreed for the loyalty program. Checkout will
// also need to verify the account balance and reserve the points atomically.
export function maxTransferRedemptionPoints(subtotal: number, balance: number) {
  const subtotalCents = Math.round(subtotal * 100);
  if (subtotalCents < 2_020_000 || balance < 100) return 0;
  const maximumPercent = subtotalCents < 6_000_000 ? 15 : 18;
  for (let points = Math.min(1500, Math.floor(balance / 100) * 100); points > 0; points -= 100) {
    const redemptionCents = points * 1000;
    const transferCents = Math.round((subtotalCents - redemptionCents) * 11 / 100);
    if ((redemptionCents + transferCents) * 100 <= subtotalCents * maximumPercent) return points;
  }
  return 0;
}
