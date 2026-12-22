import { readMissionPoints } from "@/lib/commerce/mission-points.server";
import Link from "next/link";
import PointRewardPicker from "./PointRewardPicker";
import { availablePointRewards } from "@/lib/commerce/order-gifts";
import MissionClaim from "./MissionClaim";
import { configuredLoyaltyMissions } from "@/lib/commerce/loyalty-missions";
import { redirect } from "next/navigation";
import { ORDER_GIFT_THRESHOLDS, PRODUCT_REWARD_LEVELS } from "@/lib/commerce/loyalty";
import { createClient, createServiceRoleClient } from "@/utils/supabase/server";

export default async function MisPuntosPage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/mis-puntos");

  const missionPoints = await readMissionPoints().catch(() => null);
  const missions = missionPoints ? configuredLoyaltyMissions(missionPoints) : [];
  const [{ data, error }, { data: awards }] = await Promise.all([
    db.rpc("purchase_loyalty_balance"),
    missions.length > 0 ? db.from("loyalty_mission_awards").select("mission, points") : Promise.resolve({ data: [] }),
  ]);
  const points = error ? null : Number(data ?? 0);
  const nextPreview = points === null ? undefined : PRODUCT_REWARD_LEVELS.find(level => level > points);
  const rewardsEnabled = process.env.DALUZ_POINT_REWARDS === "1";
  const rewards = rewardsEnabled
    ? await availablePointRewards(createServiceRoleClient())
    : [];
  const format = new Intl.NumberFormat("es-AR");

  return (
    <section className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <h1 className="text-3xl">Mis puntos</h1>
      <div className="space-y-2 rounded-xl bg-[#4a0d10] p-6 text-[#fff2e9]">
        {points === null
          ? <p>Por ahora no pudimos consultar tu saldo.</p>
          : <p className="text-2xl"><strong>{format.format(points)} puntos</strong> disponibles</p>}
        <p>Sumás 1 punto por cada $220 pagados en productos. Los puntos se acreditan cuando el pedido ya está pagado y entregado.</p>
      </div>
      {!missionPoints && <p role="status">No pudimos consultar las misiones. Intentá nuevamente.</p>}
      {missions.length > 0 && <section className="space-y-3" aria-labelledby="loyalty-missions">
        <h2 id="loyalty-missions" className="text-xl">Misiones</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {missions.map(mission => {
            const earned = (awards ?? []).filter(award => award.mission === mission.id)
              .reduce((total, award) => total + award.points, 0);
            return <li key={mission.id} className="space-y-2 rounded-lg border border-[#7d1d2b]/30 p-4">
              <h3>{mission.title}</h3>
              <p>{mission.description}</p>
              <span className="block text-sm">+{mission.points} puntos{mission.id === "purchase_review" ? " por producto" : ""}</span>
              {earned > 0 && <span className="block text-sm">{earned} puntos acreditados</span>}
              {mission.id === "profile_photo" && !earned && <Link className="underline" href="/perfil">Ir a mi perfil</Link>}
              {(mission.id === "purchase_review" || !earned) && <MissionClaim mission={mission.id} />}
            </li>;
          })}
        </ul>
      </section>}
      {rewardsEnabled && <>
      <h2 className="text-xl">Canjes por puntos</h2>
      {rewards.length > 0 && points !== null
        ? <PointRewardPicker options={rewards.sort((a, b) => a.points_cost - b.points_cost).map(
            ({ id, product_name, variety, points_cost, image_url }) => ({ id, product_name, variety, points_cost, image_url }),
          )} balance={points} standaloneEnabled={process.env.DALUZ_STANDALONE_POINT_REWARDS === "1"} />
        : <p>El catálogo de productos para canjear está en preparación.</p>}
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
      </>}
      {process.env.DALUZ_ORDER_GIFTS === "1" && <>
      <h2 className="text-xl">Regalos por monto</h2>
      <p>
        Un detalle desde ${format.format(ORDER_GIFT_THRESHOLDS[0])} o un regalo especial desde ${format.format(ORDER_GIFT_THRESHOLDS[1])}.
        Se toma el subtotal de productos después del cupón y antes de la transferencia.
      </p>
      </>}
    </section>
  );
}
