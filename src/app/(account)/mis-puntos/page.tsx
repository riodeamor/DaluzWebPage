import { redirect } from "next/navigation";
import { ORDER_GIFT_THRESHOLDS, PRODUCT_REWARD_LEVELS } from "@/lib/commerce/loyalty";
import { createClient } from "@/utils/supabase/server";

export default async function MisPuntosPage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/mis-puntos");

  const { data, error } = await db.rpc("purchase_loyalty_balance");
  const points = error ? null : Number(data ?? 0);
  const nextPreview = points === null ? undefined : PRODUCT_REWARD_LEVELS.find(level => level > points);
  const format = new Intl.NumberFormat("es-AR");

  return (
    <section className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <h1 className="text-3xl">Mis puntos</h1>
      <div className="space-y-2 rounded-xl bg-[#4a0d10] p-6 text-[#fff2e9]">
        {points === null
          ? <p>Por ahora no pudimos consultar tu saldo.</p>
          : <p className="text-2xl"><strong>{format.format(points)} puntos</strong> por compras</p>}
        <p>Sumás 1 punto por cada $220 pagados en productos. Los puntos se acreditan cuando el pedido ya está pagado y entregado.</p>
      </div>
      <h2 className="text-xl">Próximos canjes</h2>
      <p>El catálogo de regalos y los descuentos con puntos están en preparación.</p>
      {nextPreview !== undefined && points !== null && (
        <p>Te faltan {format.format(nextPreview - points)} puntos para el próximo nivel previsto.</p>
      )}
      <ul className="flex flex-wrap gap-2">
        {PRODUCT_REWARD_LEVELS.map(level => (
          <li key={level} className="rounded-lg border border-[#7d1d2b]/30 px-3 py-2">
            {format.format(level)} puntos
          </li>
        ))}
      </ul>
      <h2 className="text-xl">Regalos por monto en preparación</h2>
      <p>
        Un detalle desde ${format.format(ORDER_GIFT_THRESHOLDS[0])} o un regalo especial desde ${format.format(ORDER_GIFT_THRESHOLDS[1])}.
        Se toma el subtotal de productos después del cupón y antes de la transferencia.
      </p>
    </section>
  );
}
