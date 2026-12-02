import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { quoteConfiguredDelivery, requireDeliverySelection } from "./configured-delivery";

afterEach(() => vi.unstubAllEnvs());

it("loads configured postal services and rejects a stale selection after a rate change", async () => {
  vi.stubEnv("DALUZ_PARCEL_DELIVERY", "1");
  const rate = { id: "rate", weight_from_g: 0, weight_to_g: 1000, rate_ars: 3000, is_active: true };
  const row = {
    id: "pickup", name: "Sucursal", modality: "branch",
    branch_name: "Retiro de prueba", branch_address: "Calle 123", branch_postal_code: "5111",
    eligible_for_free_shipping: true, volumetric_divisor: 5000,
    carrier: { code: "andreani" },
    region: { coverage: [{ province: null, city: null, postal_from: 5109, postal_to: 5111 }] },
    rates: [rate],
  };
  const services = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    then: (resolve: (value: unknown) => unknown) => resolve({ data: [row], error: null }),
  };
  const policy = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { enabled: true, default_dispatch_point_id: "origin", free_shipping_enabled: true }, error: null }),
  };
  const db = { from: (table: string) => table === "shipping_policy" ? policy : services } as unknown as SupabaseClient;
  const input: Parameters<typeof quoteConfiguredDelivery>[1] = {
    postalCode: "X5111ABC", items: [{ productId: "item", quantity: 1, name: "Crema", price: 77000 }],
    products: [{
      id: "item", name: "Crema", status: "active", currency: "ARS", price: 77000,
      sku: null, featured_image: null, discount_transfer_percent: null, product_variants: [],
      dimensions: { length_cm: 8, width_cm: 8, height_cm: 8, shipping_weights: { content_g: 100, container_g: 25 } },
    }],
    coupon: null, threshold: 77000,
  };
  const options = (await quoteConfiguredDelivery(db, input))!;
  expect(options).toMatchObject([{ carrierCostArs: 3000, customerShippingArs: 0 }]);
  expect(services.eq).toHaveBeenCalledWith("dispatch_point_id", "origin");
  expect(await quoteConfiguredDelivery(db, { ...input, postalCode: "5000" })).toEqual([]);
  const selected = requireDeliverySelection(options, "pickup", options[0].quoteToken);
  expect(selected.parcels[0].boxId).toBe("small");
  row.carrier.code = "correo-argentino";
  const paqAr = (await quoteConfiguredDelivery(db, input))!;
  expect(paqAr[0].parcels[0].boxId).toBe("medium");
  row.carrier.code = "andreani";
  rate.rate_ars = 3500;
  const refreshed = (await quoteConfiguredDelivery(db, input))!;
  expect(() => requireDeliverySelection(refreshed, "pickup", selected.quoteToken)).toThrow("cambió");

  rate.weight_to_g = 5000;
  const wholesale = {
    ...input,
    items: [{ ...input.items[0], quantity: 20 }],
    products: [{ ...input.products[0],
      dimensions: { length_cm: 14, width_cm: 7, height_cm: 4, shipping_weights: { content_g: 100, container_g: 25 } },
    }],
  };
  expect((await quoteConfiguredDelivery(db, wholesale))![0].parcels).toMatchObject([
    { boxId: "wholesale", weightG: 2750, dimensions: [36, 26, 21] },
  ]);

  // Replay only the quoted packages. These points do not establish commercial weight brackets.
  row.carrier.code = "correo-argentino";
  row.region.coverage[0].postal_from = 5000;
  row.region.coverage[0].postal_to = 5000;
  row.branch_postal_code = "5000";
  const pilot = { ...wholesale, postalCode: "5000", threshold: null,
    items: [{ ...wholesale.items[0], price: 1000 }],
  };
  for (const [modality, largeAmount, wholesaleAmount] of [
    ["domicile", 9921, 13505],
    ["branch", 6165, 8395],
  ] as const) {
    row.modality = modality;
    row.rates = [
      { ...rate, id: "large-1220", weight_from_g: 1600, weight_to_g: 1601, rate_ars: largeAmount },
      { ...rate, id: "large-1720", weight_from_g: 1720, weight_to_g: 1721, rate_ars: largeAmount },
      { ...rate, id: "wholesale-2750", weight_from_g: 3932, weight_to_g: 3933, rate_ars: wholesaleAmount },
    ];
    const quoted = (await quoteConfiguredDelivery(db, pilot))!;
    expect(quoted).toMatchObject([{
      modality, customerShippingArs: wholesaleAmount,
      parcels: [{ boxId: "wholesale", weightG: 2750, billableWeightG: 3932 }],
    }]);
    expect(requireDeliverySelection(quoted, row.id, quoted[0].quoteToken).customerShippingArs).toBe(wholesaleAmount);
  }
});
