"use client";

import { useEffect, useState, type FormEvent } from "react";
import { postalRegion, REGIONS } from "@/lib/commerce/pricing";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Zone = {
  id: string;
  region_key: string;
  regional_rate: number | null;
  carrier_id: string | null;
  is_active: boolean;
};
type Carrier = { id: string; name: string; is_active: boolean };
const endpoint = "/api/admin/system/shipping/regional";
const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });

export default function RegionalShippingManager() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [postal, setPostal] = useState("");
  const [lookup, setLookup] = useState<{ key: string } | { error: string } | null>(null);
  const [draft, setDraft] = useState<Zone | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([fetch(endpoint), fetch("/api/admin/system/shipping/carriers")])
      .then(async ([zonesResponse, carriersResponse]) => {
        const [zoneData, carrierData] = await Promise.all([zonesResponse.json(), carriersResponse.json()]);
        if (!zonesResponse.ok || !carriersResponse.ok) throw new Error(zoneData.error || carrierData.error);
        setZones(zoneData.zones);
        setCarriers(carrierData.carriers);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  function findZone(event: FormEvent) {
    event.preventDefault();
    try {
      setLookup({ key: postalRegion(postal) });
    } catch {
      setLookup({ error: "Ingresá un código postal de cuatro dígitos o un CPA como X5000ABC." });
    }
  }

  function rateLabel(zone?: Zone) {
    if (!zone?.is_active) return "Coordinar envío";
    const tariffZone = zone.regional_rate === null && zone.region_key !== "respaldo"
      ? zones.find(row => row.region_key === "respaldo")
      : zone;
    if (!tariffZone?.is_active || tariffZone.regional_rate === null) return "Coordinar envío";
    if (tariffZone.carrier_id && !carriers.some(carrier => carrier.id === tariffZone.carrier_id && carrier.is_active)) {
      return "Transportista no disponible";
    }
    return tariffZone === zone ? pesos.format(tariffZone.regional_rate) : pesos.format(tariffZone.regional_rate) + " · Tarifa de respaldo";
  }

  async function save(event: FormEvent, zone: Zone) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region_key: zone.region_key,
          regional_rate: zone.regional_rate,
          carrier_id: zone.carrier_id,
          is_active: zone.is_active,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setZones(current => current.map(row => row.id === zone.id ? data.zone : row));
      setDraft(null);
      setMessage("Tarifa guardada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar la tarifa.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Tarifas por código postal</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={findZone} className="space-y-2">
          <Label htmlFor="shipping-postal">Código postal del cliente</Label>
          <div className="flex gap-2">
            <Input id="shipping-postal" placeholder="5000 o X5000ABC" value={postal} required
              onChange={event => { setPostal(event.target.value); setLookup(null); }} />
            <Button variant="outline" disabled={loading} type="submit">Consultar tarifa base</Button>
          </div>
        </form>
        {lookup && <p role="status">{ "error" in lookup ? lookup.error :
          REGIONS.find(region => region.key === lookup.key)?.name + " · " +
          rateLabel(zones.find(zone => zone.region_key === lookup.key))}</p>}
        <p className="text-sm text-muted-foreground">La tarifa base se cobra antes de aplicar el beneficio de envío gratis.</p>
        {loading && <p role="status">Cargando tarifas…</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {REGIONS.map(region => {
          const zone = zones.find(row => row.region_key === region.key);
          return (
            <section key={region.key} className="space-y-3 rounded-md border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-medium">{region.name}</h3>
                  <p className="text-sm text-muted-foreground">CP {region.ranges} · {rateLabel(zone)}</p>
                </div>
                {zone && <Button type="button" variant="outline" disabled={busy}
                  onClick={() => { setDraft(zone); setError(""); setMessage(""); }}>Editar tarifa</Button>}
              </div>
              {draft && draft.region_key === region.key && <form className="space-y-3" onSubmit={event => void save(event, draft)}>
                <Label htmlFor="regional-rate">Precio de envío (ARS)</Label>
                <Input id="regional-rate" type="number" required={draft.is_active && draft.region_key === "respaldo"} min="0" max="999999999" step="0.01"
                  value={draft.regional_rate ?? ""} onChange={event => setDraft({ ...draft,
                    regional_rate: event.target.value === "" ? null : Number(event.target.value) })} />
                {draft.region_key !== "respaldo" && <p className="text-sm text-muted-foreground">
                  Si dejás el precio vacío y la zona está activa, se usa la tarifa y el transportista de la zona de respaldo.
                </p>}
                <Label htmlFor="regional-carrier">Transportista</Label>
                <select id="regional-carrier" className="block rounded-md border bg-background p-2"
                  value={draft.carrier_id ?? ""} onChange={event => setDraft({ ...draft, carrier_id: event.target.value || null })}>
                  <option value="">Sin transportista asignado</option>
                  {carriers.filter(carrier => carrier.is_active || carrier.id === draft.carrier_id).map(carrier =>
                    <option key={carrier.id} value={carrier.id}>{carrier.name}{carrier.is_active ? "" : " (inactivo)"}</option>)}
                </select>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={draft.is_active}
                    onChange={event => setDraft({ ...draft, is_active: event.target.checked })} />
                  Cotizar envíos en esta zona
                </label>
                {!draft.is_active && <p className="text-sm">Los clientes de esta zona tendrán que coordinar el envío.</p>}
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>Guardar</Button>
                  <Button type="button" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>Cancelar</Button>
                </div>
              </form>}
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}
