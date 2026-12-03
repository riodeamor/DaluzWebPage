"use client";
import { useEffect, useState } from "react";
import { manualSchemas, parseManual, type ManualKind } from "@/lib/commerce/manual-shipping";
import type { Coverage } from "@/lib/commerce/shipping";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
type Row = Record<string, unknown> & { id: string | boolean; version: number; name?: string };
type Data = Record<string, Row[]>;
type Field = { key: string; label: string; type?: "number" | "checkbox" | "date" | "select" | "coverage"; options?: string; choices?: [string, string][] };
const active: Field = { key: "is_active", label: "Activo (sólo con datos confirmados)", type: "checkbox" };
const fields: Record<ManualKind, Field[]> = {
  points: [{ key: "name", label: "Nombre" }, { key: "province", label: "Provincia" }, { key: "city", label: "Localidad" }, { key: "address", label: "Dirección desde donde salen los pedidos" }, { key: "postal_code", label: "Código postal / CPA" }, active],
  regions: [{ key: "name", label: "Nombre" }, { key: "coverage", label: "Cobertura", type: "coverage" }, active],
  services: [{ key: "name", label: "Nombre" }, { key: "region_id", label: "Región", type: "select", options: "regions" }, { key: "dispatch_point_id", label: "Desde dónde sale el pedido", type: "select", options: "points" }, { key: "carrier_id", label: "Transportista", type: "select", options: "carriers" }, { key: "modality", label: "Cómo recibe el pedido el cliente", type: "select", choices: [["domicile", "Envío a domicilio"], ["branch", "Retiro en sucursal"]] }, { key: "branch_name", label: "Nombre de sucursal" }, { key: "branch_address", label: "Dirección de sucursal" }, { key: "branch_postal_code", label: "CP de sucursal" }, { key: "oca_coverage_reference", label: "OCA: referencia de cobertura cuando Andreani y Correo Argentino no llegan" }, { key: "volumetric_divisor", label: "Divisor volumétrico confirmado por el transportista", type: "number" }, { key: "eligible_for_free_shipping", label: "Servicio elegible para envío gratis", type: "checkbox" }, active],
  rates: [{ key: "service_id", label: "Servicio", type: "select", options: "services" }, { key: "weight_from_g", label: "Peso desde (g, incluido)", type: "number" }, { key: "weight_to_g", label: "Peso hasta (g, excluido)", type: "number" }, { key: "rate_ars", label: "Tarifa manual confirmada (ARS)", type: "number" }, { key: "confirmed_reference", label: "Referencia del precio confirmado" }, { key: "confirmed_on", label: "Fecha de confirmación", type: "date" }, active],
  weights: [{ key: "product_id", label: "Producto", type: "select", options: "products" }, { key: "variant_id", label: "Variante (si corresponde)", type: "select", options: "variants" }, { key: "weight_g", label: "Peso nuevo confirmado por unidad (g)", type: "number" }, active],
  policy: [{ key: "default_dispatch_point_id", label: "Lugar de salida habitual para pedidos nuevos", type: "select", options: "points" }, { key: "packaging_weight_g", label: "Embalaje adicional por pedido (g, confirmado)", type: "number" }, { key: "enabled", label: "Habilitar modelo manual", type: "checkbox" }, { key: "free_shipping_enabled", label: "Activar beneficio de envío gratis", type: "checkbox" }, { key: "free_shipping_threshold_ars", label: "Envío gratis desde (ARS, inclusive)", type: "number" }],
};
const names: Record<ManualKind, string> = { points: "Desde dónde salen tus pedidos", regions: "Zonas de envío", services: "Servicios", rates: "Tarifas de envío", weights: "Pesos por producto", policy: "Política y embalaje" };
function blank(kind: ManualKind): Record<string, unknown> {
  return Object.fromEntries(fields[kind].map(f => [f.key, f.type === "checkbox" ? false : f.type === "coverage" ? [] : f.key === "modality" ? "domicile" : f.key === "free_shipping_threshold_ars" ? 90000 : null]));
}
type PlaceSuggestion = { id: string; province: string; city: string | null };

function CoverageSearch({ onSelect }: { onSelect: (place: PlaceSuggestion) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const name = query.trim();
    if (name.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("Buscando…");
      try {
        const search = async (entity: string, fields: string) => {
          const params = new URLSearchParams({ nombre: name, campos: fields, max: "6" });
          const response = await fetch(`https://apis.datos.gob.ar/georef/api/${entity}?${params}`, { signal: controller.signal });
          if (!response.ok) throw new Error("Georef");
          return response.json();
        };
        const [provinceData, cityData] = await Promise.all([
          search("provincias", "id,nombre"),
          search("localidades", "id,nombre,provincia"),
        ]);
        if (controller.signal.aborted) return;
        const provinces = provinceData.provincias as { id: string; nombre: string }[];
        const cities = cityData.localidades as { id: string; nombre: string; provincia: { nombre: string } }[];
        const suggestions = [
          ...provinces.map(place => ({ id: `province-${place.id}`, province: place.nombre, city: null })),
          ...cities.map(place => ({ id: place.id, province: place.provincia.nombre, city: place.nombre })),
        ];
        setResults(suggestions);
        setStatus(suggestions.length ? "" : "Sin coincidencias. Podés ingresar los datos manualmente.");
      } catch {
        if (!controller.signal.aborted) setStatus("La búsqueda no está disponible. Podés ingresar los datos manualmente.");
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  const changeQuery = (value: string) => {
    setQuery(value);
    setResults([]);
    setStatus("");
  };
  return <div className="space-y-2">
    <label className="block">Buscar provincia o localidad
      <Input type="search" value={query} onChange={e => changeQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} placeholder="Ej. San Martín de los Andes" />
    </label>
    {status && <p role="status" className="text-sm">{status}</p>}
    {results.length > 0 && <ul className="divide-y rounded border">
      {results.map(place => <li key={place.id}><button className="w-full p-2 text-left hover:bg-muted focus-visible:outline" type="button" onClick={() => { onSelect(place); changeQuery(""); }}>
        {place.city ? `${place.city}, ${place.province}` : `${place.province} (provincia)`}
      </button></li>)}
    </ul>}
  </div>;
}

function Form({ kind, row, defaults, data, saved, cancel }: { kind: ManualKind; row?: Row; defaults?: Record<string, unknown>; data: Data; saved: () => Promise<void>; cancel?: () => void }) {
  const isUnquilloOrigin = kind === "points" && row?.name?.trim().toLowerCase() === "unquillo" && String(row.city).trim().toLowerCase() === "unquillo";
  const [draft, setDraft] = useState<Record<string, unknown>>(() => row ? Object.fromEntries(fields[kind].map(f => [f.key, row[f.key] ?? null])) : { ...blank(kind), ...defaults });
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const change = (key: string, value: unknown) => setDraft(previous => ({ ...previous, [key]: value,
    ...(kind === "rates" && ["rate_ars", "weight_from_g", "weight_to_g", "service_id"].includes(key)
      ? { is_active: false, confirmed_reference: null, confirmed_on: null } : {}) }));
  const save = async () => {
    const values = { ...draft };
    for (const field of fields[kind]) if (field.type === "number" && values[field.key] !== null && values[field.key] !== "") values[field.key] = Number(values[field.key]);
    if (kind === "services" && values.volumetric_divisor == null && row?.volumetric_divisor === undefined) delete values.volumetric_divisor;
    const parsed = parseManual(kind, values);
    if (!parsed.success) { setMessage(parsed.error.issues[0]?.message || "Revisá los datos."); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/system/shipping/manual", { method: row ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id: row?.id, version: row?.version, values: parsed.data }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      await saved(); cancel?.(); setMessage("Guardado.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "No se guardó. Tu borrador se conserva."); } finally { setBusy(false); }
  };
  return <form onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-3 rounded border p-4">
    <h3 className="font-medium">{row?.name || (row ? names[kind] : "Nuevo registro")}</h3>
    {isUnquilloOrigin && !draft.postal_code && <Button type="button" variant="outline"
      onClick={() => change("postal_code", "5109")}>Completar CP 5109 de Unquillo</Button>}
    {kind === "points" && row && String(row.city).trim().toLowerCase() === "río ceballos" &&
      !draft.address && !draft.postal_code && <Button type="button" variant="outline" onClick={() => {
        setDraft(previous => ({ ...previous, address: "Av. San Martín 4444", postal_code: "5111", is_active: false }));
      }}>Precargar Correo Argentino de Río Ceballos como lugar de salida</Button>}
    {kind === "services" && !row && <Button type="button" variant="outline" onClick={() => {
      const carrier = data.carriers?.find(item => item.code === "correo_argentino");
      setDraft(previous => ({
        ...previous,
        name: "Correo Argentino · Retiro en Unquillo",
        carrier_id: carrier?.id ?? null,
        modality: "branch",
        branch_name: "Correo Argentino · Unquillo",
        branch_address: "Av. San Martín 2035, Unquillo, Córdoba",
        branch_postal_code: "5109",
        is_active: false,
      }));
    }}>Precargar sucursal de Correo Argentino en Unquillo</Button>}
    {kind === "services" && <p className="text-sm">Una sucursal de retiro es el destino del cliente. Para cotizar por código postal, cargá un rango sin provincia ni localidad y confirmá la tarifa y el divisor volumétrico del transportista.</p>}
    {kind === "rates" && <p className="text-sm">Cargá un precio por tramo y por servicio. El peso para cobrar es el mayor entre el peso de la caja armada y el peso calculado a partir de sus medidas. El límite superior queda afuera. Por ejemplo, para incluir 500 g, escribí 501 como límite superior. Podés guardar la tarifa inactiva mientras confirmás el precio con el transportista.</p>}
    <fieldset disabled={busy} className="space-y-3">{fields[kind].map(field => {
      const options: Row[] = field.options === "variants" ? ((data.products?.find(p => p.id === draft.product_id)?.product_variants || []) as Row[]).map(v => ({ ...v, name: String(v.title) })) : data[field.options || ""] || [];
      if (field.type === "coverage") {
        const rules = (draft.coverage || []) as Coverage[];
        return <div key={field.key} className="space-y-3">
          {rules.length < 100 && <CoverageSearch onSelect={place => {
            const suggested = { province: place.province, city: place.city, postal_from: null, postal_to: null };
            const emptyRule = rules.findIndex(rule => Object.values(rule).every(value => value === null));
            change("coverage", emptyRule < 0 ? [...rules, suggested] : rules.map((rule, index) => index === emptyRule ? suggested : rule));
          }} />}
          <p className="text-sm">Podés editar la provincia y localidad sugeridas. Si necesitás limitar la cobertura por código postal, completá ambos límites.</p>
          {rules.map((rule, i) => <div className="grid gap-2 sm:grid-cols-2" key={i}>
          {(["province", "city", "postal_from", "postal_to"] as const).map(key => <label key={key}>{({ province: "Provincia", city: "Localidad", postal_from: "CP desde", postal_to: "CP hasta" })[key]}<Input aria-label={`${key} cobertura ${i + 1}`} value={rule[key] ?? ""} type={key.startsWith("postal") ? "number" : "text"} onChange={e => change("coverage", rules.map((r, index) => index === i ? { ...r, [key]: e.target.value === "" ? null : key.startsWith("postal") ? Number(e.target.value) : e.target.value } : r))} /></label>)}
          <Button type="button" variant="outline" onClick={() => change("coverage", rules.filter((_, index) => index !== i))}>Quitar cobertura {i + 1}</Button>
        </div>)}<Button type="button" disabled={rules.length >= 100} onClick={() => change("coverage", [...rules, { province: null, city: null, postal_from: null, postal_to: null }])}>Agregar cobertura</Button></div>;
      }
      if (field.type === "checkbox") return <label key={field.key} className="flex gap-2"><input type="checkbox" checked={draft[field.key] === true} onChange={e => change(field.key, e.target.checked)} />{field.label}</label>;
      if (field.type === "select") return <label className="block" key={field.key}>{field.label}<select aria-label={field.label} className="block w-full rounded border p-2" value={String(draft[field.key] ?? "")} onChange={e => { change(field.key, e.target.value || null); if (field.key === "product_id") change("variant_id", null); }}>
        <option value="">Pendiente de definir</option>{field.choices ? field.choices.map(([value, label]) => <option key={value} value={value}>{label}</option>) : options.map(o => <option key={String(o.id)} value={String(o.id)}>{o.name || o.id}{o.is_active === false ? " (inactivo)" : ""}</option>)}
      </select></label>;
      return <label className="block" key={field.key}>{field.label}<Input aria-label={field.label} type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"} min={field.type === "number" ? 0 : undefined} step={field.type === "number" ? field.key.endsWith("ars") ? "0.01" : "1" : undefined} value={String(draft[field.key] ?? "")} onChange={e => change(field.key, e.target.value || null)} /></label>;
    })}<Button type="submit">{row ? "Guardar" : "Crear borrador"}</Button>{cancel && <Button type="button" variant="outline" onClick={cancel}>Cancelar</Button>}</fieldset>
    {message && <p role="status">{message}</p>}
  </form>;
}
export default function ManualShippingManager() {
  const [data, setData] = useState<Data>({});
  const [selectedId, setSelectedId] = useState<string | boolean>();
  const [creatingZone, setCreatingZone] = useState(false);
  const [creatingService, setCreatingService] = useState(false);
  const [editingService, setEditingService] = useState<string | boolean>();
  const [creatingRate, setCreatingRate] = useState<string | boolean>();
  const [editingRate, setEditingRate] = useState<string | boolean>();
  const [creatingPoint, setCreatingPoint] = useState(false);
  const [creatingWeight, setCreatingWeight] = useState(false);
  const [error, setError] = useState("");
  const load = async () => {
    const response = await fetch("/api/admin/system/shipping/manual", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setData(result);
    setError("");
  };
  const refresh = () => { void load().catch(e => setError(e.message)); };
  useEffect(refresh, []); // eslint-disable-line react-hooks/exhaustive-deps
  const zones = [...(data.regions || [])].sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"));
  const zone = zones.find(item => item.id === selectedId);
  const services = (data.services || []).filter(item => item.region_id === zone?.id);
  const scopedData = { ...data, regions: zone ? [zone] : [], services };

  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Zonas de envío</h2>
      {data.regions && <Button type="button" onClick={() => { setSelectedId(undefined); setCreatingZone(true); }}>Nueva zona de envío</Button>}
    </div>
    {error && <div role="alert"><p>{error}</p><Button type="button" variant="outline" onClick={refresh}>Reintentar</Button></div>}
    {!data.regions && !error && <p role="status">Cargando zonas…</p>}
    {data.regions && !zones.length && <p>Todavía no hay zonas guardadas.</p>}
    {zones.length > 0 && <ul className="divide-y rounded border">
      {zones.map(item => <li key={String(item.id)} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div>
          <p className="font-semibold">{item.name}</p>
          <p className="text-sm">{((item.coverage || []) as Coverage[]).map(rule => [
            rule.province, rule.city,
            rule.postal_from === null ? null : rule.postal_from === rule.postal_to
              ? "CP " + String(rule.postal_from).padStart(4, "0")
              : "CP " + String(rule.postal_from).padStart(4, "0") + " a " + String(rule.postal_to).padStart(4, "0"),
          ].filter(Boolean).join(" · ")).join("; ") || "Cobertura pendiente"}</p>
          <p className="text-sm">{item.is_active ? "Activa" : "Borrador"} · {(data.services || []).filter(service => service.region_id === item.id).length} servicios</p>
        </div>
        <Button type="button" variant="outline" aria-expanded={selectedId === item.id} onClick={() => {
          setCreatingZone(false);
          setSelectedId(selectedId === item.id ? undefined : item.id);
          setCreatingService(false); setEditingService(undefined); setCreatingRate(undefined); setEditingRate(undefined);
          refresh();
        }}>{selectedId === item.id ? "Cerrar" : "Editar zona"}</Button>
      </li>)}
    </ul>}
    {creatingZone && <Form kind="regions" data={data} saved={load} cancel={() => setCreatingZone(false)} />}
    {zone && <section className="space-y-4" aria-label={zone.name}>
      <Form key={String(zone.id) + "-" + zone.version} kind="regions" row={zone} data={data} saved={load} />
      <div className="flex flex-wrap items-center gap-3"><h3 className="font-semibold">Servicios y tarifas de {zone.name}</h3>
        {!creatingService && <Button type="button" onClick={() => setCreatingService(true)}>Nuevo servicio</Button>}
      </div>
      {creatingService && <Form kind="services" defaults={{ region_id: zone.id }} data={scopedData} saved={load} cancel={() => setCreatingService(false)} />}
      {services.map(service => {
        const rates = (data.rates || []).filter(rate => rate.service_id === service.id);
        return <section key={String(service.id)} className="space-y-3 rounded border p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h4 className="font-semibold">{service.name}</h4>
            <Button type="button" variant="outline" onClick={() => setEditingService(editingService === service.id ? undefined : service.id)}>{editingService === service.id ? "Cerrar edición" : "Editar servicio"}</Button>
            <Button type="button" onClick={() => setCreatingRate(service.id)}>Nueva tarifa</Button>
          </div>
          {editingService === service.id && <Form key={service.version} kind="services" row={service} data={scopedData} saved={load} cancel={() => setEditingService(undefined)} />}
          {creatingRate === service.id && <Form kind="rates" defaults={{ service_id: service.id }} data={{ ...scopedData, services: [service] }} saved={load} cancel={() => setCreatingRate(undefined)} />}
          {rates.map(rate => <div key={String(rate.id)} className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span>{rate.rate_ars == null ? "Precio pendiente" : new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(Number(rate.rate_ars))} · {String(rate.weight_from_g ?? "—")} a {String(rate.weight_to_g ?? "—")} g · {rate.is_active ? "Activa" : "Borrador"}</span>
              <Button type="button" variant="outline" onClick={() => setEditingRate(editingRate === rate.id ? undefined : rate.id)}>{editingRate === rate.id ? "Cerrar edición" : "Editar tarifa"}</Button>
            </div>
            {editingRate === rate.id && <Form key={rate.version} kind="rates" row={rate} data={scopedData} saved={load} cancel={() => setEditingRate(undefined)} />}
          </div>)}
        </section>;
      })}
    </section>}
    {data.policy && <details className="space-y-3 rounded border p-4">
      <summary className="cursor-pointer font-medium">Desde dónde salen tus pedidos, pesos y reglas de envío</summary>
      <p className="text-sm">Elegí una vez el lugar de salida habitual. Se usa para los pedidos nuevos. Las sucursales donde retiran los clientes se cargan en las opciones de entrega de cada zona.</p>
      <p className="text-sm">Lugar de salida habitual: {data.points?.find(point => point.id === data.policy?.[0]?.default_dispatch_point_id)?.name ?? "Sin configurar"}.</p>
      <Button type="button" variant="outline" onClick={() => setCreatingPoint(!creatingPoint)}>Agregar lugar de salida</Button>
      {creatingPoint && <Form kind="points" data={data} saved={load} cancel={() => setCreatingPoint(false)} />}
      {(data.points || []).map(row => <Form key={String(row.id) + "-" + row.version} kind="points" row={row} data={data} saved={load} />)}
      <Button type="button" variant="outline" onClick={() => setCreatingWeight(!creatingWeight)}>Nuevo peso por producto</Button>
      {creatingWeight && <Form kind="weights" data={data} saved={load} cancel={() => setCreatingWeight(false)} />}
      {(data.weights || []).map(row => <Form key={String(row.id) + "-" + row.version} kind="weights" row={row} data={data} saved={load} />)}
      {data.policy.map(row => <Form key={row.version} kind="policy" row={row} data={data} saved={load} />)}
    </details>}
  </section>;
}
