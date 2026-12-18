import type { SupabaseClient } from "@supabase/supabase-js";
import { availablePointRewards, rewardShipment } from "./order-gifts";
import { QuoteError } from "./pricing";

export const STANDALONE_REDEMPTION_FEE = 200;

export async function resolveStandaloneRewards(db: SupabaseClient, ids: readonly string[], userId?: string) {
  if (process.env.DALUZ_STANDALONE_POINT_REWARDS !== "1" || !userId) {
    throw new QuoteError("Los pedidos de solo canjes todavía no están disponibles.");
  }
  const [catalog, balance] = await Promise.all([
    availablePointRewards(db), db.rpc("loyalty_balance_for", { p_user_id: userId }),
  ]);
  if (balance.error) throw balance.error;
  const selected = ids.map(id => catalog.find(option => option.id === id));
  if (new Set(ids).size !== ids.length || !selected.every(option => option !== undefined)) {
    throw new QuoteError("Cambió la disponibilidad de tus canjes. Revisá la selección.");
  }
  const points = selected.reduce((total, option) => total + option.points_cost, STANDALONE_REDEMPTION_FEE);
  if (points > Number(balance.data ?? 0)) throw new QuoteError("No tenés puntos suficientes para los productos y el armado.");
  return {
    points, preparationPoints: STANDALONE_REDEMPTION_FEE,
    rewards: selected.map(option => ({ product: option.product_name, variety: option.variety, points: option.points_cost })),
    shipments: await Promise.all(selected.map(option => rewardShipment(db, option))),
  };
}
