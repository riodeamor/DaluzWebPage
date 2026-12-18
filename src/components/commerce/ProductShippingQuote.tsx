"use client";

import ShippingCoordinationNotice from "./ShippingCoordinationNotice";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCart } from "@/contexts/CartContext";
import { useCommerceQuote } from "@/hooks/useCommerceQuote";

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });

export default function ProductShippingQuote({ item }: {
  item: Parameters<typeof useCommerceQuote>[0][number];
}) {
  const { postalCode } = useCart();
  const [draft, setDraft] = useState<string | null>(null);
  const [submittedPostalCode, setSubmittedPostalCode] = useState("");
  const { quote, error, pending, shippingToCoordinate } = useCommerceQuote(
    submittedPostalCode ? [item] : [], submittedPostalCode, "",
  );

  return (
    <details className="space-y-3 rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Calcular envío de este producto</summary>
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        setSubmittedPostalCode((draft ?? postalCode).trim().toUpperCase());
      }}>
        <Label htmlFor="product-postal-code">Tu código postal</Label>
        <div className="flex gap-2">
          <Input id="product-postal-code" autoComplete="postal-code" placeholder="Ej. 5109"
            required maxLength={12} value={draft ?? postalCode}
            onChange={event => { setDraft(event.target.value); setSubmittedPostalCode(""); }} />
          <Button type="submit" variant="outline" disabled={pending}>Calcular</Button>
        </div>
      </form>
      <div aria-live="polite">
        {pending && <p>Calculando envío…</p>}
        {shippingToCoordinate ? <ShippingCoordinationNotice /> : error && <p role="alert">{error}</p>}
        {quote?.deliveryOptions?.length ? <ul className="space-y-1">
          {quote.deliveryOptions.map(option => <li key={option.serviceId}>
            {option.modality === "domicile" ? "Envío a domicilio" : "Retiro en sucursal"} · {option.name} · {option.customerShippingArs === 0 ? "Gratis" : pesos.format(option.customerShippingArs)}
            {option.destination && <span className="block text-muted-foreground">{option.destination.address} · CP {option.destination.postalCode}</span>}
          </li>)}
        </ul> : null}

        {quote && !quote.deliveryOptions && quote.shipping !== null &&
          <p>Envío estimado · {quote.shipping === 0 ? "Gratis" : pesos.format(quote.shipping)}</p>}
        {quote && <p className="mt-2 text-muted-foreground">El carrito recalcula el envío para todos los productos y los descuentos aplicados.</p>}
      </div>
    </details>
  );
}
