import { describe, expect, it } from "vitest";
import { maxTransferRedemptionPoints, orderGiftProgress, purchasePoints, remainingForThreshold } from "./loyalty";
import { previewOrderGifts } from "./order-gift-preview";

describe("purchase rewards", () => {
  it.each([
    [11_000, 0, 50],
    [15_000, 0, 68],
    [88_000, 9_680, 356],
    [220, 0.01, 0],
    [0, 10, 0],
  ])("rounds points down on paid merchandise (%d minus %d)", (subtotal, transfer, expected) => {
    expect(purchasePoints(subtotal, transfer)).toBe(expected);
  });

  it("uses the exact post-coupon subtotal for shipping progress", () => {
    expect(remainingForThreshold(76_999.99, 77_000)).toBe(0.01);
    expect(remainingForThreshold(77_000, 77_000)).toBe(0);
    expect(remainingForThreshold(77_100, 77_000)).toBe(0);
  });
});


describe("gift levels", () => {
  it("replaces the lower gift exactly at the next threshold", () => {
    expect(orderGiftProgress(44_999.99, [45_000, 88_000])).toEqual({ reached: null, next: 45_000, missing: 0.01 });
    expect(orderGiftProgress(87_000, [45_000, 88_000])).toEqual({ reached: 45_000, next: 88_000, missing: 1_000 });
    expect(orderGiftProgress(88_000, [45_000, 88_000])).toEqual({ reached: 88_000, next: null, missing: 0 });
  });

  it("shows only the options of the applicable configured level", () => {
    const config = JSON.stringify([{ threshold: 45_000, product: "Mini" }, { threshold: 88_000, product: "Dúo" }]);
    expect(previewOrderGifts(88_000, config)?.options).toEqual([{ threshold: 88_000, product: "Dúo" }]);
    expect(previewOrderGifts(88_000, "{")).toBeNull();
    expect(previewOrderGifts(88_000, "[]")).toBeNull();
  });
});

describe("transfer redemption limits", () => {
  it.each([[50_000, 200], [60_000, 400], [80_000, 600], [100_000, 700], [300_000, 1500]])(
    "caps points at the allowed discount for a %d subtotal", (subtotal, expected) => {
      expect(maxTransferRedemptionPoints(subtotal, 2_000)).toBe(expected);
    },
  );
  it("respects the balance and the proposed minimum", () => {
    expect(maxTransferRedemptionPoints(80_000, 375)).toBe(300);
    expect(maxTransferRedemptionPoints(20_199.99, 2_000)).toBe(0);
  });
});
