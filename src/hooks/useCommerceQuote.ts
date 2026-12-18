"use client";
import { useEffect, useState } from "react";
import type { Quote } from "@/lib/commerce/pricing";
import type { CartItem } from "@/contexts/CartContext";
export function useCommerceQuote(items: readonly Pick<CartItem, "productId" | "variantId" | "name" | "price" | "quantity">[], postalCode: string, couponCode: string, paymentMethod: "mercadopago" | "bank_transfer" = "mercadopago", deliveryServiceId?: string, loyaltyPoints?: number, orderGiftId?: string, pointRewardId?: string, standaloneRewardIds?: string[]) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("daluz-quote-refresh", refresh);
    window.addEventListener("focus", refresh);
    return () => { window.removeEventListener("daluz-quote-refresh", refresh); window.removeEventListener("focus", refresh); };
  }, []);
  const hasItems = items.length > 0 || Boolean(standaloneRewardIds?.length);
  const key = JSON.stringify({ items: items.map(({ productId, variantId, name, price, quantity }) => ({ productId, variantId, name, price, quantity })), postalCode: postalCode || undefined, couponCode: couponCode || undefined, paymentMethod, standaloneRewardIds, pointRewardId: pointRewardId || undefined, orderGiftId: orderGiftId || undefined, loyaltyPoints: loyaltyPoints || undefined, deliveryServiceId: deliveryServiceId || undefined, revision });
  const [result, setResult] = useState<{ key: string; quote: Quote | null; error: string; shippingToCoordinate?: boolean }>({ key: "", quote: null, error: "" });
  useEffect(() => {
    if (!hasItems) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/cart/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: key, signal: abort.signal })
        .then(async response => {
          const data = await response.json();
          if (!response.ok) {
            if (!abort.signal.aborted) setResult({ key, quote: null, error: data.error || "No pudimos calcular la compra.", shippingToCoordinate: data.shippingToCoordinate === true });
            return;
          }
          if (!abort.signal.aborted) setResult({ key, quote: data.quote, error: "" });
        }).catch(e => { if (!abort.signal.aborted) setResult({ key, quote: null, error: e.message || "No pudimos calcular la compra." }); });
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [key, hasItems]);
  return { quote: result.key === key ? result.quote : null, error: result.key === key ? result.error : "", pending: hasItems && result.key !== key, shippingToCoordinate: result.key === key && (result.shippingToCoordinate === true || result.quote?.deliveryOptions?.length === 0) };
}
