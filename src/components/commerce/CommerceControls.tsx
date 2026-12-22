"use client";
import { Gift } from "lucide-react";
import ShippingCoordinationNotice from "./ShippingCoordinationNotice";
import { useState } from "react";
import { useCart } from "@/contexts/CartContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { purchasePoints, remainingForThreshold } from "@/lib/commerce/loyalty";
import { useAuthContext } from "@/contexts/AuthContext";
import type { Quote } from "@/lib/commerce/pricing";
export default function CommerceControls({ quote, error, pending, shippingToCoordinate = false, includePostal = false, standalone = false }: { quote: Quote | null; error: string; pending: boolean; shippingToCoordinate?: boolean; includePostal?: boolean; standalone?: boolean }) {
  const { postalCode, setPostalCode, couponCode, setCouponCode, deliveryServiceId, setDeliveryServiceId, orderGiftId, setOrderGiftId, pointRewardId, setPointRewardId } = useCart();
  const { user } = useAuthContext();
  const [postalDraft, setPostalDraft] = useState<string | null>(null);
  const [draft, setDraft] = useState(couponCode);
  const money = (value: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(value);
  const selectedDelivery = quote?.deliveryOptions?.find(option => option.serviceId === deliveryServiceId);
  const eligibleForFreeShipping = quote && (
    quote.deliveryOptions ? selectedDelivery?.eligibleForFreeShipping : quote.shipping !== null
  );
  const threshold = quote?.freeShippingThreshold;
  const missingForFreeShipping = quote && eligibleForFreeShipping && threshold != null
    ? remainingForThreshold(quote.netProducts, threshold)
    : 0;
  const estimatedPoints = quote ? purchasePoints(quote.netProducts, quote.transferDiscount) : 0;
  const couponControls = <div className="space-y-2">
    <Label className="block" htmlFor={includePostal ? "cart-coupon" : "checkout-coupon"}>Cupón de descuento</Label>
    <Input id={includePostal ? "cart-coupon" : "checkout-coupon"} placeholder="Ingresá tu cupón" maxLength={40} value={draft} onChange={e => setDraft(e.target.value)} />
    <Button type="button" disabled={pending || !draft.trim()} onClick={() => { setCouponCode(draft.trim().toUpperCase()); window.dispatchEvent(new Event("daluz-quote-refresh")); }}>Aplicar</Button>
    {couponCode && <Button type="button" variant="outline" onClick={() => { setCouponCode(""); setDraft(""); }}>Quitar cupón</Button>}
  </div>;
  return <div className="commerce-controls space-y-3 text-sm">
    {includePostal && <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      const nextPostalCode = (postalDraft ?? postalCode).trim().toUpperCase();
      if (nextPostalCode !== postalCode) setDeliveryServiceId("");
      setPostalCode(nextPostalCode);
      setPostalDraft(null);
      window.dispatchEvent(new Event("daluz-quote-refresh"));
    }}>
      <Label className="block" htmlFor="cart-postal">Código postal para calcular envío</Label>
      <div className="flex gap-2">
        <Input id="cart-postal" placeholder="Ej. 5009" autoComplete="postal-code" maxLength={12} required value={postalDraft ?? postalCode} onChange={event => setPostalDraft(event.target.value)} />
        <Button type="submit" disabled={pending}>Calcular</Button>
      </div>
      <a className="inline-block underline" href="https://www.correoargentino.com.ar/formularios/cpa" target="_blank" rel="noopener noreferrer">No sé mi código postal</a>
    </form>}
    {standalone ? null : includePostal ? <details className="commerce-controls__coupon" open={couponCode ? true : undefined}>
      <summary>¿Tenés un cupón de descuento?</summary>
      <div className="pt-3">{couponControls}</div>
    </details> : couponControls}
    {quote?.deliveryOptions?.length ? <fieldset className="space-y-2">
      <legend className="font-semibold">Cómo querés recibir tu pedido</legend>
      {quote.deliveryOptions.map(option => <label key={option.serviceId} className="flex gap-2 rounded border p-2">
        <input type="radio" name={includePostal ? "cart-delivery" : "checkout-delivery"}
          checked={deliveryServiceId === option.serviceId} onChange={() => setDeliveryServiceId(option.serviceId)} />
        <span>
          {option.modality === "domicile" ? "Envío a domicilio" : "Retiro en sucursal"} · {option.name}
          {" · "}{option.customerShippingArs === 0 ? "Gratis" : money(option.customerShippingArs)}
          {option.destination && <span className="block">{option.destination.address} · CP {option.destination.postalCode}</span>}
        </span>
      </label>)}
    </fieldset> : null}
    {!standalone && pointRewardId && !pending && (
      <section className="daluz-cart-benefit space-y-2" aria-label="Canje por puntos">
        {quote?.pointReward?.imageUrl && <img src={quote.pointReward.imageUrl} alt="" className="size-16 rounded-md object-cover" />}
        {quote?.pointReward && <p><strong>Canje con puntos</strong> · {quote.pointReward.product}
          {quote.pointReward.variety && ` · ${quote.pointReward.variety}`} · {quote.pointReward.points.toLocaleString("es-AR")} puntos</p>}
        <button type="button" className="underline" onClick={() => setPointRewardId("")}>Quitar producto canjeado</button>
      </section>
    )}
    {!pending && !error && quote?.orderGifts && (
      <section className="daluz-cart-benefit space-y-2" aria-label="Regalo por monto">
        <h3 className="daluz-cart-benefit__heading"><Gift size={17} aria-hidden="true" /> Regalos por monto</h3>
        {quote.orderGifts.next !== null && (
          <p>Sumá <strong>{money(quote.orderGifts.missing)}</strong> en productos para elegir {quote.orderGifts.next === 88_000 ? "un regalo especial" : "un detalle"}.</p>
        )}
        {quote.orderGifts.options.length > 0 && (
          <>
            <strong>{quote.orderGifts.selectedId ? "Tu regalo está seleccionado" : "Ya podés elegir tu regalo"}</strong>
            <ul className="flex snap-x gap-2 overflow-x-auto pb-2">
              {quote.orderGifts.options.map(option => (
                <li key={option.id} className="min-w-32 shrink-0 snap-start">
                  <button type="button" aria-pressed={orderGiftId === option.id}
                    className="daluz-cart-benefit__choice h-full w-full text-left"
                    onClick={() => setOrderGiftId(option.id)}>
                    {option.imageUrl && <img src={option.imageUrl} alt="" loading="lazy" className="mb-2 aspect-square w-full max-w-24 rounded-md object-cover" />}
                    {option.product}{option.variety && <span className="block">{option.variety}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    )}
    {!standalone && orderGiftId && !pending && (
      <button type="button" onClick={() => setOrderGiftId("")} className="underline">Quitar regalo</button>
    )}
    {includePostal && !pending && !error && !quote?.orderGifts && quote?.giftPreview && (
      <section className="daluz-cart-benefit space-y-2" aria-label="Vista previa de regalos">
        <strong>Regalos por monto · vista previa</strong>
        {quote.giftPreview.reached !== null && (
          <p>Alcanzaste el {quote.giftPreview.reached === 88_000 ? "nivel de regalo especial" : "nivel de detalle"}.</p>
        )}
        {quote.giftPreview.next !== null && (
          <p>Sumá {money(quote.giftPreview.missing)} en productos para llegar al {quote.giftPreview.next === 88_000 ? "regalo especial" : "primer regalo"}.</p>
        )}
        <ul className="flex snap-x gap-2 overflow-x-auto pb-2" aria-label="Opciones de regalo de ejemplo">
          {quote.giftPreview.options.map((option, index) => (
            <li key={index} className="min-w-32 shrink-0 snap-start rounded border border-[#fff2e9]/25 p-2">
              <strong>{option.product}</strong>
              {option.variety && <span className="block">{option.variety}</span>}
            </li>
          ))}
        </ul>
      </section>
    )}
    <div aria-live="polite">
      {pending && <p>Calculando…</p>}{shippingToCoordinate ? <ShippingCoordinationNotice /> : error && <p role="alert">{error}</p>}
      {quote?.coupon && <p>Cupón {quote.coupon.code} aplicado: −{money(quote.couponDiscount)}{!quote.coupon.combinable_con_transferencia && ". Este cupón no permite descuento adicional por transferencia."}</p>}
      {!!quote?.loyalty?.applied && <p>Descuento por puntos: −{money(quote.loyalty.applied * 10)}</p>}
      {quote && quote.transferDiscount > 0 && <p>Descuento por transferencia: −{money(quote.transferDiscount)}</p>}
      {!pending && !error && missingForFreeShipping > 0 && quote?.shipping !== 0 && (
        <p className="daluz-cart-benefit mt-2">Te faltan <strong>{money(missingForFreeShipping)}</strong> en productos para el envío gratis con esta opción.</p>
      )}
      {!pending && !error && user && estimatedPoints > 0 && (
        <p className="daluz-cart-benefit mt-2">Con este subtotal sumarías <strong>{estimatedPoints} {estimatedPoints === 1 ? "punto" : "puntos"}</strong> al completar tu compra.</p>
      )}
      {quote && !quote.deliveryOptions && quote.shipping !== null && <p>Envío · {quote.zoneName}{quote.carrierName ? ` · ${quote.carrierName}` : ""}: {quote.shipping === 0 ? "Gratis" : money(quote.shipping)}</p>}
      {quote?.shipping === 0 && <p className="daluz-cart-benefit mt-2 font-semibold">¡Tenés envío gratis!</p>}
      {quote && quote.shipping === null && !shippingToCoordinate && <p>{quote.deliveryOptions
        ? "Elegí una opción para calcular el total."
        : "Ingresá el código postal para conocer el envío y el total final."}</p>}
    </div>
  </div>;
}
