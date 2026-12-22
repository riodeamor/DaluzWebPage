"use client";

import { useEffect, useState, type FormEvent } from "react";

type Field = { id: string; title: string };

export default function MissionPointsForm() {
  const [fields, setFields] = useState<Field[]>([]);
  const [points, setPoints] = useState<Record<string, number>>({});
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/beneficios/misiones", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setFields(result.fields);
      setPoints(result.points);
    } catch {
      setError("No pudimos consultar los puntajes de las misiones.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields.map(({ id }) => [id, Number(form.get(id))]));
    setSaving(true);
    setStatus("");
    setError("");
    try {
      const response = await fetch("/api/admin/beneficios/misiones", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "No pudimos guardar los puntajes.");
        return;
      }
      setPoints(result.points);
      setStatus("Puntajes guardados.");
    } catch {
      setError("No pudimos guardar los puntajes.");
    } finally {
      setSaving(false);
    }
  }

  return <section aria-labelledby="mission-points-title" className="space-y-3 rounded-lg border p-4">
    <h2 id="mission-points-title">Puntos por misión</h2>
    <p className="text-sm">Ingresá 0 para pausar una misión. Las fotos e historias ya enviadas conservan su puntaje.</p>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Cargando puntajes…</p>}
    {!loading && !fields.length && <button type="button" onClick={() => void load()} className="underline">Reintentar</button>}
    {fields.length > 0 && <form onSubmit={save} className="space-y-3">
      <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ id, title }) => <label key={id} className="space-y-1">
          <span className="block">{title}</span>
          <input className="w-full rounded border bg-transparent p-2" name={id} type="number" min={0} max={1500} step={1} required defaultValue={points[id]} />
        </label>)}
      </fieldset>
      <button type="submit" disabled={saving} className="rounded border px-3 py-2">{saving ? "Guardando…" : "Guardar puntajes"}</button>
      <p role="status">{status}</p>
    </form>}
  </section>;
}
