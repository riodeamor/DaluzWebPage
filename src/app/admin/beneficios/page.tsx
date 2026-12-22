"use client";

import MissionPointsForm from "./MissionPointsForm";

import { useEffect, useState, type FormEvent } from "react";
import { compressImage } from "@/lib/media/compress-image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ORDER_GIFT_THRESHOLDS, PRODUCT_REWARD_LEVELS } from "@/lib/commerce/loyalty";

type Option = {
  id: string;
  product_name: string;
  catalog_product_id?: string | null;
  variety: string | null;
  image_url?: string | null;
  threshold: number | null;
  points_cost: number | null;
  units: number;
  available: number;
  weight_g: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  is_active: boolean;
};

type CatalogProduct = {
  id: string;
  name: string;
  slug: string;
  shipping: { weightG: number; dimensions: [number, number, number] } | null;
};

const endpoint = "/api/admin/beneficios";
const format = new Intl.NumberFormat("es-AR");
const dimensions = [
  ["length_cm", "Largo (cm)"], ["width_cm", "Ancho (cm)"], ["height_cm", "Alto (cm)"],
] as const;

export default function AdminBenefitsPage() {
  const [items, setItems] = useState<Option[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [productId, setProductId] = useState("");
  const [editing, setEditing] = useState<Option | null>(null);
  const [kind, setKind] = useState<"gift" | "reward">("gift");
  const [image, setImage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formVersion, setFormVersion] = useState(0);

  async function refresh() {
    const response = await fetch(endpoint, { cache: "no-store" });
    if (!response.ok) throw new Error("No pudimos cargar los regalos y canjes.");
    const { items } = await response.json();
    setItems(items);
  }

  useEffect(() => {
    async function loadCatalog() {
      const response = await fetch(endpoint + "?catalogo", { cache: "no-store" });
      if (!response.ok) throw new Error("No pudimos cargar el catálogo de productos.");
      const result = await response.json();
      setProducts(result.products);
    }
    const refreshCatalog = () => { void loadCatalog().catch((err: Error) => setError(err.message)); };
    refreshCatalog();
    window.addEventListener("focus", refreshCatalog);
    refresh().catch((err: Error) => setError(err.message)).finally(() => setLoading(false));
    return () => window.removeEventListener("focus", refreshCatalog);
  }, []);

  function selectOption(option: Option | null) {
    setEditing(option);
    setProductId(option?.catalog_product_id ?? "");
    setImage(option?.image_url ?? "");
    setKind(option?.points_cost != null ? "reward" : "gift");
    setFormVersion(version => version + 1);
  }

  async function mutate(method: "POST" | "PATCH", body: object, message: string, afterSave?: () => void) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      setNotice(message);
      afterSave?.();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos completar la operación.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadPhoto(file: File) {
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", await compressImage(file));
      const response = await fetch(endpoint, { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error || "No pudimos subir la foto.");
      setImage(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos subir la foto.");
    } finally {
      setUploading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mutate(editing ? "PATCH" : "POST", {
      id: editing?.id, kind, image_url: image || null, level: Number(form.get("level")),
      units: Number(form.get("units")),
      ...(productId ? { catalog_product_id: productId } : {
        product_name: form.get("product_name"), variety: String(form.get("variety") ?? "").trim() || null,
        weight_g: Number(form.get("weight_g")), length_cm: Number(form.get("length_cm")),
        width_cm: Number(form.get("width_cm")), height_cm: Number(form.get("height_cm")),
      }),
    }, editing ? "Cambios guardados." : "Borrador guardado.", () => selectOption(null));
  }

  const selectedProduct = products.find(product => product.id === productId);
  const levels = kind === "gift" ? ORDER_GIFT_THRESHOLDS : PRODUCT_REWARD_LEVELS;
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <h1 className="text-2xl font-semibold">Regalos y canjes</h1>
      <p>Prepará opciones para el catálogo de beneficios. La publicación para clientes se habilita por separado.</p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <MissionPointsForm />
      <form key={formVersion} onSubmit={save} className="space-y-4 rounded-lg border p-4" id="benefit-option">
        <h2 className="font-semibold">{editing ? "Editar opción" : "Nueva opción"}</h2>
        <fieldset disabled={busy || uploading} className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">Tipo de beneficio
            <select className="rounded-md border bg-background p-2" value={kind} disabled={Boolean(editing)}
              onChange={event => setKind(event.target.value === "gift" ? "gift" : "reward")}>
              <option value="gift">Regalo por monto de compra</option>
              <option value="reward">Canje por puntos</option>
            </select>
          </label>
          <label className="grid gap-1">{kind === "gift" ? "Monto mínimo de compra" : "Costo del canje"}
            <select key={kind} className="rounded-md border bg-background p-2" name="level" defaultValue={editing?.threshold ?? editing?.points_cost ?? levels[0]}>
              {levels.map(level => <option key={level} value={level}>{kind === "gift" ? `$${format.format(level)}` : `${format.format(level)} puntos`}</option>)}
            </select>
          </label>
          <label className="grid gap-1">Producto del catálogo
            <select className="rounded-md border bg-background p-2" value={productId}
              required={!editing} disabled={Boolean(editing?.catalog_product_id)}
              onChange={event => setProductId(event.target.value)}>
              <option value="">{editing ? "Conservar datos de la opción existente" : "Elegí un producto"}</option>
              {products.map(product => <option key={product.id} value={product.id}>{product.name} · {product.slug}</option>)}
            </select>
          </label>
          {selectedProduct && <div className="space-y-1 text-sm">
            {selectedProduct.shipping
              ? <p>{format.format(selectedProduct.shipping.weightG)} g · {selectedProduct.shipping.dimensions.map(value => format.format(value)).join(" × ")} cm</p>
              : <p>Podés guardar el borrador. Completá el peso y las medidas del producto antes de activar.</p>}
            <a className="underline" href={`/admin/products/edit/${selectedProduct.id}`} target="_blank" rel="noopener noreferrer">Editar ficha del producto</a>
          </div>}
          {editing && !productId && <>
          <label className="grid gap-1">Nombre <Input name="product_name" required maxLength={120} defaultValue={editing?.product_name} /></label>
          <label className="grid gap-1">Variante (opcional) <Input name="variety" maxLength={120} defaultValue={editing?.variety ?? ""} /></label>
          <label className="grid gap-1">Peso del producto con envase (g) <Input type="number" name="weight_g" required min="1" defaultValue={editing?.weight_g ?? ""} /></label>
          {dimensions.map(([field, label]) => <label key={field} className="grid gap-1">{label}
            <Input type="number" name={field} required min="0.01" step="any" defaultValue={editing?.[field] ?? ""} />
          </label>)}
          </>}
          <label className="grid gap-1">Unidades asignadas <Input type="number" name="units" required min="0" defaultValue={editing?.units ?? 0} /></label>
        </fieldset>
        <div className="space-y-2">
          {image && <img src={image} alt="Vista previa de la foto" className="size-24 rounded-md object-cover" />}
          <label className="grid gap-1">
            {image ? "Reemplazar foto" : "Foto (opcional)"}
            <Input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || uploading}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void uploadPhoto(file);
              }} />
          </label>
          {uploading && <p role="status">Subiendo foto…</p>}
          {image && <Button type="button" variant="outline" disabled={busy || uploading} onClick={() => setImage("")}>Quitar foto</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || uploading || (!editing && !productId)}>{editing ? "Guardar cambios" : "Guardar como borrador"}</Button>
          {editing && <Button type="button" variant="outline" disabled={busy || uploading} onClick={() => selectOption(null)}>Cancelar edición</Button>}
        </div>
      </form>
      <section className="space-y-3" aria-label="Opciones guardadas">
        <h2 className="font-semibold">Opciones guardadas</h2>
        {loading ? <p>Cargando opciones…</p> : !items.length && !error && <p>Todavía no hay opciones.</p>}
        {items.map(item => (
          <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <div>
              {item.image_url && <img src={item.image_url} alt="" className="mb-2 size-16 rounded-md object-cover" />}
              <h3 className="font-semibold">{item.product_name}{item.variety && ` · ${item.variety}`}</h3>
              <p>{item.threshold != null ? `Regalo desde $${format.format(item.threshold)}` : `Canje por ${format.format(item.points_cost ?? 0)} puntos`}</p>
              <p>{item.is_active ? "Activa" : "Inactiva"} · {item.units} asignadas · {item.available} disponibles</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy || uploading} onClick={() => {
                selectOption(item);
                document.getElementById("benefit-option")?.scrollIntoView({ block: "start" });
              }}>Editar</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() =>
                void mutate("PATCH", { id: item.id, is_active: !item.is_active }, item.is_active ? "Opción pausada." : "Opción activada en el Admin.")
              }>{item.is_active ? "Pausar" : "Activar"}</Button>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
