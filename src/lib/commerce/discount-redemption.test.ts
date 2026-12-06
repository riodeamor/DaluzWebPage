import { expect, it } from "vitest";
import { quoteLoyaltyRedemption } from "./discount-redemption";
import { calculateQuote } from "./pricing";

const items = [{ productId: "bruma", price: 60_000, quantity: 1 }];

it("quotes points before transfer and uses the reduced subtotal for delivery", () => {
  const { credit, maximum } = quoteLoyaltyRedemption(items, { bruma: 11 }, 900, 400);
  expect(maximum).toBe(400);
  expect(calculateQuote(items, credit, true, { bruma: 11 }, 2500, 57_000))
    .toMatchObject({ netProducts: 56_000, discount: 10_160, shipping: 2500, total: 52_340 });
});

it("honors actual transfer rates and rejects oversized redemptions", () => {
  expect(quoteLoyaltyRedemption(items, { bruma: 17 }, 900, 0).maximum).toBe(0);
  expect(() => quoteLoyaltyRedemption(items, { bruma: 11 }, 900, 500)).toThrow();
  expect(() => quoteLoyaltyRedemption(items, { bruma: 11 }, 300, 400)).toThrow();
});
