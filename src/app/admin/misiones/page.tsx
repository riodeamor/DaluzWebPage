import { notFound } from "next/navigation";
import { requireAdmin, getServiceClient } from "@/lib/auth/helpers";
import { LOYALTY_MEDIA_BUCKET } from "@/lib/commerce/loyalty-media";
import { moderateMission } from "./actions";

export default async function AdminMissionsPage({ searchParams }: { searchParams: { error?: string } }) {
  if (!(await requireAdmin()).ok) notFound();
  const db = getServiceClient();
  const { data, error } = await db.from("loyalty_media_submissions")
    .select("id,mission,points,image_path,instagram_handle,products(name),orders(order_number)")
    .eq("status", "pending").order("created_at").limit(50);
  const entries = await Promise.all((data ?? []).map(async entry => ({
    ...entry,
    image: entry.image_path
      ? (await db.storage.from(LOYALTY_MEDIA_BUCKET).createSignedUrl(entry.image_path, 300)).data?.signedUrl
      : null,
  })));
  return <main className="space-y-4 p-6">
    <h1>Misiones pendientes</h1>
    {searchParams.error && <p role="alert">No se pudo aprobar la misión. Verificá el pedido y, si corresponde, aprobá primero la reseña.</p>}
    {error && <p role="alert">No pudimos cargar las misiones.</p>}
    {!error && entries.length === 0 && <p>No hay misiones pendientes.</p>}
    {entries.map(entry => {
      const product = Array.isArray(entry.products) ? entry.products[0] : entry.products;
      const order = Array.isArray(entry.orders) ? entry.orders[0] : entry.orders;
      return <article key={entry.id} className="space-y-2 rounded border p-4">
        <h2>{entry.mission === "review_photo" ? "Foto en reseña" : "Mostrá cómo lo usás"} · {product?.name}</h2>
        <p>Pedido {order?.order_number} · {entry.points} puntos</p>
        {entry.instagram_handle && <p>Instagram · @{entry.instagram_handle}</p>}
        {entry.image && <a className="underline" href={entry.image} target="_blank" rel="noreferrer">Ver imagen</a>}
        <form action={moderateMission} className="flex gap-2">
          <input type="hidden" name="id" value={entry.id} />
          <button className="rounded border px-3 py-1" name="decision" value="yes">Aprobar y acreditar</button>
          <button className="rounded border px-3 py-1" name="decision" value="no">Rechazar</button>
        </form>
      </article>;
    })}
  </main>;
}
