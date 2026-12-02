"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { formatCurrency } from "@/lib/admin-display";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Costs = {
  customerShippingArs: number | null;
  carrierQuoteArs: number | null;
  costCents: number | null;
};

export default function DispatchCost({ orderId }: { orderId: string }) {
  const inputId = useId();
  const [costs, setCosts] = useState<Costs | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const endpoint = "/api/admin/orders/" + encodeURIComponent(orderId) + "/dispatch-cost";

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (controller.signal.aborted) return;
      setCosts(data);
      setDraft(data.costCents === null ? "" : (data.costCents / 100).toFixed(2));
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message || "No pudimos cargar el costo de despacho.");
    });
    return () => controller.abort();
  }, [endpoint]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!costs || busy || !draft.trim()) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ costCents: Math.round(Number(draft) * 100), expectedCostCents: costs.costCents }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setCosts({ ...costs, costCents: result.costCents });
      setDraft((result.costCents / 100).toFixed(2));
      setMessage("Costo final guardado.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "No pudimos guardar el costo.");
    } finally {
      setBusy(false);
    }
  }

  const paid = costs?.customerShippingArs;
  const actual = costs?.costCents;
  const difference = paid != null && actual != null ? (actual - Math.round(paid * 100)) / 100 : null;

  return <section className="space-y-3 rounded-md border p-4 text-sm" aria-labelledby={inputId + "-title"}>
    <h4 id={inputId + "-title"} className="font-semibold text-azul-profundo">Costo del envío</h4>
    {!costs && !error && <p role="status">Cargando costo de despacho…</p>}
    {costs && <>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
        <dt>Cotizado por el transportista</dt><dd>{costs.carrierQuoteArs == null ? "Sin registro" : formatCurrency(costs.carrierQuoteArs)}</dd>
        <dt>Cobrado al cliente</dt><dd>{paid == null ? "Sin registro" : formatCurrency(paid)}</dd>
        {difference !== null && <>
          <dt>{difference < 0 ? "Cobrado por encima del costo" : "Cubierto por Da Luz"}</dt>
          <dd>{formatCurrency(Math.abs(difference))}</dd>
        </>}
      </dl>
      <form onSubmit={save} className="space-y-2">
        <Label htmlFor={inputId}>Costo final del despacho (ARS)</Label>
        <div className="flex flex-wrap gap-2">
          <Input id={inputId} type="number" required min="0" max="999999999.99" step="0.01"
            className="w-44" value={draft} disabled={busy}
            onChange={event => { setDraft(event.target.value); setMessage(""); }} />
          <Button type="submit" disabled={busy || !draft.trim()}>{busy ? "Guardando…" : "Guardar costo"}</Button>
        </div>
      </form>
    </>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
