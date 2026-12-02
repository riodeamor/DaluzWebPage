import { expect, it } from "vitest";
import { quoteDeliveryOptions } from "./delivery-options";

it("prices home and branch separately, preserving carrier cost when shipping is free after the coupon", () => {
  const input: Parameters<typeof quoteDeliveryOptions>[0] = {
    items: [{ productId: "p1", price: 80000, quantity: 1 }],
    catalog: [{ id: "p1", dimensions: {
      length_cm: 8, width_cm: 8, height_cm: 8,
      shipping_weights: { content_g: 100, container_g: 25 },
    } }],
    boxes: [{ id: "small", inside: [8, 8, 8], outside: [10, 10, 10], emptyWeightG: 150 }],
    services: [
      { id: "home", name: "A domicilio", modality: "domicile", eligibleForFreeShipping: false,
        volumetricDivisor: 5000, rates: [{ id: "home-rate", fromG: 0, toG: 500, amountArs: 3800 }] },
      { id: "branch", name: "Retiro", modality: "branch", eligibleForFreeShipping: true,
        branchName: "Sucursal de prueba", branchAddress: "Calle de prueba 1", branchPostalCode: "5111",
        volumetricDivisor: 5000, rates: [{ id: "branch-rate", fromG: 0, toG: 500, amountArs: 3000 }] },
    ],
    coupon: { id: "coupon", code: "TEST", type: "fixed", value: 3000, minimum_purchase: 0,
      expires_at: null, usage_limit: null, is_active: true, archived: false,
      combinable_con_transferencia: false, updated_at: "2026-12-02" },
    threshold: 77000,
  };
  expect(quoteDeliveryOptions(input)).toMatchObject([
    { serviceId: "home", destination: null, carrierCostArs: 3800, customerShippingArs: 3800 },
    { serviceId: "branch", destination: { postalCode: "5111" }, carrierCostArs: 3000, customerShippingArs: 0 },
  ]);
  expect(quoteDeliveryOptions({ ...input, coupon: { ...input.coupon!, value: 3001 } })[1].customerShippingArs).toBe(3000);
});
