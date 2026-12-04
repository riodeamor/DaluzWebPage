import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CartItem } from "@/lib/services/checkout.service";
import type { CheckoutProduct } from "@/lib/payments/checkout-catalog";
import { readShippingSpec } from "@/lib/products/shipping-spec";
import { quoteDeliveryOptions } from "./delivery-options";
import { QuoteError, type Coupon } from "./pricing";
import { planShippingParcels, type ShippingBox } from "./shipping-parcels";
import { miCorreoClient } from "./micorreo";
import { z } from "zod";

const paqArMinimum: ShippingBox["outside"] = [16, 11, 0.5];
const boxes: ShippingBox[] = [
  { id: "small", inside: [8, 8, 8], outside: [10, 10, 10], emptyWeightG: 150 },
  { id: "medium", inside: [15, 12, 9], outside: [17, 14, 11], emptyWeightG: 180 },
  { id: "large", inside: [18, 18, 18], outside: [20, 20, 20], emptyWeightG: 220 },
  { id: "wholesale", inside: [35, 25, 20], outside: [36, 26, 21], emptyWeightG: 250 },
];
const paqArBoxes = boxes.filter(box => box.outside[0] >= 16 && box.outside[1] >= 11);
const priorityProvinces: Record<string, string> = {
  "4400": "A", "5500": "M", "5000": "X", "3000": "S", "2000": "S",
  "8370": "Q", "8300": "Q", "8400": "R", "4600": "Y", "4700": "K", "1000": "C",
};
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
  const catalog = input.products.map(({ id, dimensions }) => ({ id, dimensions }));
  const quote = (available: Service[], cartons: ShippingBox[]) => quoteDeliveryOptions({
    ...input, catalog, services: available, boxes: cartons,
  });
  const client = miCorreoClient();
  let live: Service[] = [];
  const destination = input.postalCode.trim().toUpperCase();
  if (client && /^(?:\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(destination)) {
    const origin = await db.from("shipping_dispatch_points").select("postal_code")
      .eq("id", policy.default_dispatch_point_id).eq("is_active", true).maybeSingle();
    const plan = planShippingParcels(input.items.map(item => ({ quantity: item.quantity,
      ...readShippingSpec(dimensionsByProduct.get(item.productId), item.variantId ?? null)!,
    })), paqArBoxes);
    const parcels = [...new Map((plan ?? []).map(parcel => [`${parcel.dimensions.join("x")}:${parcel.weightG}`, parcel])).values()];
    if (origin.data?.postal_code && parcels.length && parcels.length <= 12) {
      const province = destination.length === 8 ? destination[0] : priorityProvinces[String(postal)];
      try {
        const [prices, branches] = await Promise.all([
          Promise.all(parcels.map(async parcel => ({ parcel,
            rates: await client.rates(origin.data!.postal_code, String(postal).padStart(4, "0"), parcel),
          }))),
          province ? client.branches(String(postal), province).catch(() => []) : [],
        ]);
        const service = (type: "D" | "S") => ({
          eligibleForFreeShipping: policy.free_shipping_enabled,
          volumetricDivisor: null,
          rates: prices.flatMap(({ parcel, rates }) => {
            const matches = rates.filter(rate => rate.deliveredType === type);
            if (matches.length !== 1) return [];
            return [{ id: `micorreo:${type}:${parcel.dimensions.join("x")}:${parcel.weightG}`,
              amountArs: matches[0].price, exactParcel: { dimensions: parcel.dimensions, weightG: parcel.weightG } }];
          }),
        });
        live = [{ ...service("D"), id: "micorreo:domicile", name: "PAQ.AR Clásico", modality: "domicile" },
          ...branches.map((branch): Service => ({ ...service("S"), id: `micorreo:branch:${branch.id}`,
            name: "PAQ.AR Clásico", modality: "branch", branchName: branch.name,
            branchAddress: branch.address, branchPostalCode: branch.postalCode,
          }))];
      } catch {
        // A carrier error or an invalid response leaves the existing regional quote available.
      }
    }
  }
  const liveOptions = live.length ? quote(live, paqArBoxes) : [];
  const options = liveOptions.length ? liveOptions : quote(services, boxes);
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
