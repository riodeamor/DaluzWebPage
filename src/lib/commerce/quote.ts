import type { SupabaseClient } from "@supabase/supabase-js";
import { ProductsRepository } from "@/lib/repositories/products.repository";
import { resolveCheckoutItems } from "@/lib/payments/checkout-catalog";
import { calculateQuote, postalRegion, QuoteError, ShippingCoordinationError, type Coupon } from "./pricing";
import { readFreeShippingThreshold } from "./free-shipping";
import { quoteConfiguredDelivery } from "./configured-delivery";
import { resolveOrderGift, resolvePointReward } from "./order-gifts";
import { resolveStandaloneRewards } from "./standalone-redemptions";
import { quoteLoyaltyRedemption } from "./discount-redemption";
import type { z } from "zod";
import type { quoteSchema } from "./schemas";

export async function quoteCart(db: SupabaseClient, input: z.infer<typeof quoteSchema>, userId?: string) {
  const standalone = input.standaloneRewardIds
    ? await resolveStandaloneRewards(db, input.standaloneRewardIds, userId) : null;
  const products = input.items.length ? await new ProductsRepository(db).findManyByIds(input.items.map(i => i.productId)) : [];
  const items = resolveCheckoutItems(input.items, products);
  let coupon: Coupon | null = null;
  if (input.couponCode) {
    const { data, error } = await db.from("coupons").select("*").eq("code", input.couponCode).single();
    if (error || !data) throw new QuoteError("Cupón no encontrado.");
    coupon = data as Coupon;
    calculateQuote(items, coupon, false, {}, null, null);
    const { data: available, error: availabilityError } = await db.rpc("coupon_available", { p_coupon_id: coupon.id });
    if (availabilityError?.code === "PGRST202") throw new QuoteError("Los cupones todavía no están disponibles para esta compra.");
    if (availabilityError) throw availabilityError;
    if (!available) throw new QuoteError("El cupón no está disponible o agotó sus usos.");
  }
  const threshold = standalone ? null : await readFreeShippingThreshold(db);
  const region = input.postalCode ? postalRegion(input.postalCode) : null;
  const percentages = Object.fromEntries(products.map(p => [p.id, p.discount_transfer_percent ?? 0]));
  const requestedPoints = input.loyaltyPoints ?? 0;
  let loyalty: { balance: number; maximum: number; applied: number } | undefined;
  let pricingCoupon = coupon;
  const canDiscount = !standalone && process.env.DALUZ_LOYALTY_DISCOUNTS === "1" && !coupon && input.paymentMethod === "bank_transfer";
  if (input.pointRewardId && !userId) throw new QuoteError("Iniciá sesión para canjear un producto.");
  let balance = 0;
  if (userId && (canDiscount || input.pointRewardId)) {
    const { data: balanceResult, error } = await db.rpc("loyalty_balance_for", { p_user_id: userId });
    if (error) throw error;
    balance = Math.max(0, Number(balanceResult ?? 0));
  }
  const pointReward = await resolvePointReward(db, input.pointRewardId, balance);
  if (canDiscount && userId) {
    const availableForDiscount = balance - (pointReward.reward?.points ?? 0);
    const { maximum, credit } = quoteLoyaltyRedemption(items, percentages, availableForDiscount, requestedPoints);
    loyalty = { balance, maximum, applied: requestedPoints };
    pricingCoupon = credit;
  } else if (requestedPoints) {
    throw new QuoteError("El descuento por puntos está disponible por transferencia y sin otro cupón.");
  }

  const productsQuote = calculateQuote(items, pricingCoupon, false, {}, null, threshold);
  const { gifts, parcelItem, parcelProduct } = standalone
    ? { gifts: null, parcelItem: undefined, parcelProduct: undefined }
    : await resolveOrderGift(db, productsQuote.netProducts, input.orderGiftId);
  const showLoyalty = (quote: ReturnType<typeof calculateQuote>) => ({
    ...quote,
    ...(standalone ? { standaloneRewards: { points: standalone.points, preparationPoints: standalone.preparationPoints, rewards: standalone.rewards } } : {}),
    ...(gifts ? { orderGifts: gifts } : {}), ...(pointReward.reward ? { pointReward: pointReward.reward } : {}), ...(loyalty ? { loyalty } : {}),
    ...(requestedPoints ? { coupon: null, couponDiscount: 0 } : {}),
  });
  const options = region && input.postalCode
    ? await quoteConfiguredDelivery(db, { postalCode: input.postalCode, items: [...items, ...(parcelItem ? [parcelItem] : []), ...(pointReward.parcelItem ? [pointReward.parcelItem] : []), ...(standalone?.shipments.flatMap(line => line.parcelItem ? [line.parcelItem] : []) ?? [])],
      products: [...products, ...(parcelProduct ? [parcelProduct] : []), ...(pointReward.parcelProduct ? [pointReward.parcelProduct] : []), ...(standalone?.shipments.flatMap(line => line.parcelProduct ? [line.parcelProduct] : []) ?? [])], coupon: pricingCoupon, threshold })
    : null;
  if (options) {
    const delivery = options.find(option => option.serviceId === input.deliveryServiceId);
    const quote = calculateQuote(items, pricingCoupon, input.paymentMethod === "bank_transfer", percentages,
      delivery?.customerShippingArs ?? null, null);
    return { items, coupon, deliveryOptions: options, quote: {
      ...showLoyalty(quote), region, freeShippingThreshold: threshold,
      deliveryOptions: options.map(({ carrierCostArs, parcels, ...option }) => option),
    } };
  }
  let rate: number | null = null, zoneName: string | null = null, carrierName: string | null = null;
  if (region) {
    const findZone = (key: string) => db.from("shipping_zones")
      .select("id,name,is_active,regional_rate,carrier_id").eq("region_key", key).single();
    const { data: zone, error } = await findZone(region);
    const unavailable = "La tarifa de esta zona no está disponible. Contactanos para coordinar el envío.";
    if (error || !zone?.is_active) throw new ShippingCoordinationError(unavailable);

    let tariffZone = zone;
    if (zone.regional_rate === null && region !== "respaldo") {
      const { data: fallback, error: fallbackError } = await findZone("respaldo");
      if (fallbackError || !fallback?.is_active) throw new ShippingCoordinationError(unavailable);
      tariffZone = fallback;
    }
    if (tariffZone.regional_rate === null) throw new ShippingCoordinationError(unavailable);
    rate = Number(tariffZone.regional_rate);
    if (!Number.isFinite(rate) || rate < 0) throw new ShippingCoordinationError("La tarifa de envío no es válida.");
    zoneName = zone.name;
    if (tariffZone.carrier_id) {
      const { data: carrier, error: carrierError } = await db.from("shipping_carriers").select("name,is_active").eq("id", tariffZone.carrier_id).single();
      if (carrierError || !carrier?.is_active) throw new ShippingCoordinationError("El transportista de esta zona no está disponible.");
      carrierName = carrier.name;
    }
  }
  const quote = calculateQuote(items, pricingCoupon, input.paymentMethod === "bank_transfer", percentages, rate, threshold);
  return { items, coupon, deliveryOptions: null, quote: { ...showLoyalty(quote), region, zoneName, carrierName } };
}
