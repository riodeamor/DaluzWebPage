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
  const rewards = process.env.DALUZ_POINT_REWARDS === "1"
    ? await availablePointRewards(createServiceRoleClient())
    : [];
  const format = new Intl.NumberFormat("es-AR");

  return (
    <section className="daluz-benefits mx-auto max-w-4xl space-y-7 px-4 py-8 sm:py-12">
      <h1 className="text-3xl">Mis puntos</h1>
      <div className="commerce-panel daluz-benefits__balance space-y-2 p-5 sm:p-7">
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
            return <li key={mission.id} className="daluz-benefit-card space-y-2 p-4">
              <h3>{mission.title}</h3>
              <p>{mission.description}</p>
              <span className="daluz-benefit-tag">+{mission.points} puntos{mission.id === "purchase_review" ? " por producto" : ""}</span>
              {earned > 0 && <span className="block text-sm">{earned} puntos acreditados</span>}
              {mission.id === "profile_photo" && !earned && <Link className="underline" href="/perfil">Ir a mi perfil</Link>}
              {(mission.id === "purchase_review" || !earned) && <MissionClaim mission={mission.id} />}
            </li>;
          })}
        </ul>
      </section>}
      <section className="space-y-3" aria-labelledby="loyalty-rewards">
      <h2 id="loyalty-rewards" className="text-xl">Canjes por puntos</h2>
