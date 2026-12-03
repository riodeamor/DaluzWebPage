export const PURCHASE_POINTS_STEP_CENTS = 22_000;
export const PRODUCT_REWARD_LEVELS = [1100, 1600, 2200, 2700, 3300] as const;
export const ORDER_GIFT_THRESHOLDS = [45_000, 88_000] as const;

export function remainingForThreshold(subtotal: number, threshold: number) {
  return Math.max(0, Math.round(threshold * 100) - Math.round(subtotal * 100)) / 100;
}

export function purchasePoints(netProducts: number, transferDiscount: number) {
  return Math.floor(remainingForThreshold(transferDiscount, netProducts) * 100 / PURCHASE_POINTS_STEP_CENTS);
}
