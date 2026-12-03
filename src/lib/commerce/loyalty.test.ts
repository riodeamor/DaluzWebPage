import { describe, expect, it } from "vitest";
import { purchasePoints, remainingForThreshold } from "./loyalty";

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
