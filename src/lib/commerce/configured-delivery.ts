import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CartItem } from "@/lib/services/checkout.service";
import type { CheckoutProduct } from "@/lib/payments/checkout-catalog";
import { readShippingSpec } from "@/lib/products/shipping-spec";
import { quoteDeliveryOptions } from "./delivery-options";
import { QuoteError, type Coupon } from "./pricing";
import type { ShippingBox } from "./shipping-parcels";
import { z } from "zod";

const paqArMinimum: ShippingBox["outside"] = [16, 11, 0.5];
const positive = z.number().finite().positive();
const parcelPilot = z.object({
  productId: z.string().uuid(), rateId: z.string().uuid(),
  dimensions: z.tuple([positive, positive, positive]), weightG: positive,
});

type Service = Parameters<typeof quoteDeliveryOptions>[0]["services"][number];

export async function quoteConfiguredDelivery(db: SupabaseClient, input: {
  postalCode: string;
  items: CartItem[];
  products: CheckoutProduct[];
  coupon: Coupon | null;
  threshold: number | null;
}) {
  // Roll out independently of the existing regional checkout.
  if (process.env.DALUZ_PARCEL_DELIVERY !== "1") return null;

  const dimensionsByProduct = new Map(input.products.map(product => [product.id, product.dimensions]));
  if (input.items.some(item => !readShippingSpec(dimensionsByProduct.get(item.productId), item.variantId ?? null))) {
    return null;
  }

  const { data: policy, error: policyError } = await db.from("shipping_policy")
    .select("enabled,default_dispatch_point_id,free_shipping_enabled").eq("id", true).maybeSingle();
  if (policyError) throw policyError;
  if (!policy?.enabled || !policy.default_dispatch_point_id) return null;

  const { data, error } = await db.from("shipping_services").select(
    "id,name,modality,branch_name,branch_address,branch_postal_code,eligible_for_free_shipping,volumetric_divisor,parcel_pilot,origin:shipping_dispatch_points!inner(is_active),carrier:shipping_carriers!inner(is_active,code),region:shipping_regions!inner(is_active,coverage),rates:shipping_manual_rates(id,weight_from_g,weight_to_g,rate_ars,is_active)",
  ).eq("is_active", true).eq("dispatch_point_id", policy.default_dispatch_point_id)
    .eq("origin.is_active", true).eq("carrier.is_active", true).eq("region.is_active", true);
  if (error) throw error;

  const postal = Number(input.postalCode.match(/[0-9]{4}/)?.[0]);
  const services: Service[] = [];
  for (const row of data ?? []) {
    const region = Array.isArray(row.region) ? row.region[0] : row.region;
    // The initial storefront lookup has only a CP. Place-only rules cannot establish coverage.
    if (!region?.coverage?.some((rule: { province: string | null; city: string | null; postal_from: number | null; postal_to: number | null }) =>
      !rule.province && !rule.city && rule.postal_from !== null && rule.postal_to !== null &&
      postal >= rule.postal_from && postal <= rule.postal_to)) continue;
    const pilot = parcelPilot.safeParse(row.parcel_pilot);
    const [item] = input.items;
    if (row.parcel_pilot != null && (!pilot.success || input.items.length !== 1 || item.quantity !== 1 ||
        item.variantId || item.productId !== pilot.data.productId)) continue;
    const divisor = Number(row.volumetric_divisor);
    if (!pilot.success && (!Number.isFinite(divisor) || divisor <= 0)) continue;
    const carrier = Array.isArray(row.carrier) ? row.carrier[0] : row.carrier;
    const minimumParcelDimensions = /^correo[-_]argentino$/i.test(carrier?.code ?? "") ? paqArMinimum : undefined;
    const base = {
      id: row.id, name: row.name,
      eligibleForFreeShipping: policy.free_shipping_enabled && row.eligible_for_free_shipping,
      volumetricDivisor: pilot.success ? null : divisor,
      minimumParcelDimensions,
      rates: pilot.success ? row.rates.filter(rate => rate.id === pilot.data.rateId && rate.is_active && rate.rate_ars !== null)
        .map(rate => ({ id: rate.id, amountArs: Number(rate.rate_ars), exactParcel: {
          dimensions: pilot.data.dimensions, weightG: pilot.data.weightG,
        } })) : row.rates.filter(rate => rate.is_active && rate.rate_ars !== null &&
        rate.weight_from_g !== null && rate.weight_to_g !== null).map(rate => ({
        id: rate.id, fromG: rate.weight_from_g, toG: rate.weight_to_g, amountArs: Number(rate.rate_ars),
      })),
    };
    if (row.modality === "domicile") services.push({ ...base, modality: "domicile" });
    if (row.modality === "branch" && row.branch_name && row.branch_address && row.branch_postal_code) {
      services.push({ ...base, modality: "branch", branchName: row.branch_name,
        branchAddress: row.branch_address, branchPostalCode: row.branch_postal_code });
    }
  }
  // Keep the regional quote for destinations without a configured parcel service.
  if (!services.length) return null;
  const options = quoteDeliveryOptions({
    items: input.items, catalog: input.products.map(({ id, dimensions }) => ({ id, dimensions })), coupon: input.coupon, threshold: input.threshold,
    services,
    boxes: [
      { id: "small", inside: [8, 8, 8], outside: [10, 10, 10], emptyWeightG: 150 },
      { id: "medium", inside: [15, 12, 9], outside: [17, 14, 11], emptyWeightG: 180 },
      { id: "large", inside: [18, 18, 18], outside: [20, 20, 20], emptyWeightG: 220 },
      // Estimated exterior dimensions and tare for the wholesale carton.
      { id: "wholesale", inside: [35, 25, 20], outside: [36, 26, 21], emptyWeightG: 250 },
    ],
  });
  if (!options.length && services.every(service => service.volumetricDivisor === null)) return null;
  return options.map(option => ({
    ...option,
    quoteToken: createHash("sha256").update(JSON.stringify({
      postalCode: input.postalCode.trim().toUpperCase(), origin: policy.default_dispatch_point_id,
      items: input.items.map(({ productId, variantId, quantity, price }) => ({ productId, variantId, quantity, price })),
      coupon: input.coupon?.id ?? null, option,
    })).digest("hex"),
  }));
}

export function requireDeliverySelection(
  options: NonNullable<Awaited<ReturnType<typeof quoteConfiguredDelivery>>>,
  serviceId: string | undefined,
  token: string | undefined,
) {
  const selected = options.find(option => option.serviceId === serviceId && option.quoteToken === token);
  if (!selected) throw new QuoteError("La opción de entrega cambió. Volvé a cotizar y elegí cómo recibir tu pedido.");
  return selected;
}
