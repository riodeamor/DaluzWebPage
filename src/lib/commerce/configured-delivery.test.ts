import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { quoteConfiguredDelivery, requireDeliverySelection } from "./configured-delivery";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("loads configured postal services and rejects a stale selection after a rate change", async () => {
  vi.stubEnv("DALUZ_PARCEL_DELIVERY", "1");
  const rate = { id: "rate", weight_from_g: 0, weight_to_g: 1000, rate_ars: 3000, is_active: true };
  const row = {
    id: "pickup", name: "Sucursal", modality: "branch",
    branch_name: "Retiro de prueba", branch_address: "Calle 123", branch_postal_code: "5111",
    eligible_for_free_shipping: true, volumetric_divisor: 5000,
    parcel_pilot: null as unknown,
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
  expect(await quoteConfiguredDelivery(db, { ...input, postalCode: "5000" })).toBeNull();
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
  const pilotRows: (typeof row)[] = [];
  services.then = resolve => resolve({ data: pilotRows, error: null });
  const pilot = { ...wholesale, postalCode: "5000", threshold: null,
    items: [{ ...wholesale.items[0], price: 1000 }],
  };
  for (const [modality, smallAmount, largeAmount, wholesaleAmount] of [
    ["domicile", 8713, 9921, 13505],
    ["branch", 5668, 6165, 8395],
  ] as const) {
    pilotRows.push({ ...row, id: modality, modality, rates: [
      { ...rate, id: "medium-305", weight_from_g: 524, weight_to_g: 525, rate_ars: smallAmount },
      { ...rate, id: "large-1220", weight_from_g: 1600, weight_to_g: 1601, rate_ars: largeAmount },
      { ...rate, id: "large-1720", weight_from_g: 1720, weight_to_g: 1721, rate_ars: largeAmount },
      { ...rate, id: "wholesale-2750", weight_from_g: 3932, weight_to_g: 3933, rate_ars: wholesaleAmount },
    ] });
  }
  const quoted = (await quoteConfiguredDelivery(db, pilot))!;
  expect(quoted).toEqual(expect.arrayContaining([["domicile", 13505], ["branch", 8395]].map(
    ([modality, customerShippingArs]) => expect.objectContaining({ modality, customerShippingArs,
      parcels: [expect.objectContaining({ boxId: "wholesale", weightG: 2750, billableWeightG: 3932 })] }),
  )));

  for (const [quantity, domicile, branch] of [[1, 8713, 5668], [6, 9921, 6165]]) {
    const cart = { ...pilot, items: [{ ...pilot.items[0], quantity }] };
    const updated = (await quoteConfiguredDelivery(db, cart))!;
    expect(updated).toEqual(expect.arrayContaining([
      expect.objectContaining({ modality: "domicile", customerShippingArs: domicile }),
      expect.objectContaining({ modality: "branch", customerShippingArs: branch }),
    ]));
    const pickup = updated.find(option => option.modality === "branch")!;
    expect(requireDeliverySelection(updated, "branch", pickup.quoteToken).destination?.postalCode).toBe("5000");
    expect(() => requireDeliverySelection(quoted, "branch", pickup.quoteToken)).toThrow("cambió");
  }
  expect(await quoteConfiguredDelivery(db, { ...pilot, postalCode: "5001" })).toBeNull();
  expect(await quoteConfiguredDelivery(db, {
    ...pilot,
    items: [...pilot.items, { ...pilot.items[0], productId: "unmeasured", quantity: 1 }],
    products: [...pilot.products, { ...pilot.products[0], id: "unmeasured", dimensions: null }],
  })).toBeNull();

  const coupon: NonNullable<typeof input.coupon> = {
    id: "pilot", code: "PILOT", type: "fixed", value: 3000,
    minimum_purchase: 0, expires_at: null, usage_limit: null,
    is_active: true, archived: false, combinable_con_transferencia: false, updated_at: "",
  };
  const discounted = { ...pilot, threshold: 77000, coupon, items: [{ ...pilot.items[0], price: 4000 }] };
  const atThreshold = (await quoteConfiguredDelivery(db, discounted))!;
  expect(atThreshold).toHaveLength(2);
  expect(atThreshold.every(option => option.customerShippingArs === 0 && option.carrierCostArs > 0)).toBe(true);
  const below = (await quoteConfiguredDelivery(db, { ...discounted, coupon: { ...coupon, value: 3001 } }))!;
  expect(below).toHaveLength(2);
  expect(below.every(option => option.customerShippingArs === option.carrierCostArs && option.carrierCostArs > 0)).toBe(true);
  const productId = "00000000-0000-4000-8000-261203000600";
  const rateId = "00000000-0000-4000-8000-261203000512";
  for (const service of pilotRows) {
    service.parcel_pilot = { productId, rateId, dimensions: [17, 14, 11], weightG: 630 };
    service.rates = [{ ...rate, id: rateId, rate_ars: service.modality === "branch" ? 5754 : 9041 }];
  }
  const pureza = { ...pilot, items: [{ ...pilot.items[0], productId, quantity: 1 }],
    products: [{ ...pilot.products[0], id: productId, dimensions: {
      length_cm: 15, width_cm: 5.8, height_cm: 5.8, shipping_weights: { total_g: 450 },
    } }],
  };
  expect((await quoteConfiguredDelivery(db, pureza))?.map(option => option.customerShippingArs)).toEqual([9041, 5754]);
  expect(await quoteConfiguredDelivery(db, { ...pureza, items: [{ ...pureza.items[0], quantity: 2 }] })).toBeNull();

  vi.stubEnv("MICORREO_API_USER", "test-user");
  vi.stubEnv("MICORREO_API_PASSWORD", "test-password");
  vi.stubEnv("MICORREO_CUSTOMER_ID", "test-customer");
  vi.stubEnv("MICORREO_API_ENV", "test");
  const fetchMiCorreo = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/token")) return Response.json({ token: "test-token" });
    if (url.includes("/agencies?")) return Response.json([{ code: "CBA", name: "Córdoba Central", status: "ACTIVE",
      services: { pickupAvailability: true }, location: { address: { streetName: "Colón", streetNumber: "210",
        locality: "Córdoba", postalCode: "X5000AAA" } },
    }]);
    expect(JSON.parse(String(init.body))).toMatchObject({ postalCodeOrigin: "5111", postalCodeDestination: "5000" });
    return Response.json({ rates: [
      { productType: "CP", deliveredType: "D", price: 9041 },
      { productType: "CP", deliveredType: "S", price: 5754 },
    ] });
  });
  vi.stubGlobal("fetch", fetchMiCorreo);
  const origin = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { postal_code: "5111" }, error: null }),
  };
  const liveDb = { from: (table: string) => table === "shipping_dispatch_points" ? origin : db.from(table) } as unknown as SupabaseClient;
  const live = (await quoteConfiguredDelivery(liveDb, pureza))!;
  expect(live).toMatchObject([
    { serviceId: "micorreo:domicile", customerShippingArs: 9041, parcels: [{ weightG: 630 }] },
    { serviceId: "micorreo:branch:CBA", customerShippingArs: 5754, destination: { name: "Córdoba Central" } },
  ]);
  const largeCart = { ...pureza, items: [{ ...pureza.items[0], quantity: 50 }] };
  const multi = (await quoteConfiguredDelivery(liveDb, largeCart))!;
  expect(multi[0].parcels.length).toBeGreaterThan(1);
  expect(multi[0].customerShippingArs).toBe(9041 * multi[0].parcels.length);
  const eligible = { ...pureza, threshold: 77000, coupon, items: [{ ...pureza.items[0], price: 80000 }] };
  expect((await quoteConfiguredDelivery(liveDb, eligible))?.map(option => option.customerShippingArs)).toEqual([0, 0]);
  fetchMiCorreo.mockRejectedValue(new Error("temporarily unavailable"));
  expect(await quoteConfiguredDelivery(liveDb, largeCart)).toBeNull();
});
