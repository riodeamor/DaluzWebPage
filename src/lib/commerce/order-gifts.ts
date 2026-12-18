import type { SupabaseClient } from "@supabase/supabase-js";
import { orderGiftProgress, type OrderGiftThreshold } from "./loyalty";
import { QuoteError } from "./pricing";

type RewardShipment = {
  id: string; product_name: string; variety: string | null; image_url?: string | null;
  catalog_product_id?: string | null;
  length_cm: number | null; width_cm: number | null; height_cm: number | null; weight_g: number | null;
};

type GiftRow = RewardShipment & { threshold: OrderGiftThreshold };
type PointRewardRow = RewardShipment & { points_cost: number };

export async function rewardShipment(db: SupabaseClient, selected?: RewardShipment) {
  let catalogDimensions: unknown;
  if (selected?.catalog_product_id) {
    const { data, error } = await db.from("products").select("dimensions")
      .eq("id", selected.catalog_product_id).maybeSingle();
    if (error) throw error;
    catalogDimensions = data?.dimensions;
  }
  return {
    parcelItem: selected && { productId: selected.id, name: selected.product_name, quantity: 1, price: 0 },
    parcelProduct: selected && {
      id: selected.id, name: selected.product_name, status: "active", currency: "ARS", price: 0,
      sku: null, featured_image: null, discount_transfer_percent: null, product_variants: [],
      dimensions: selected.catalog_product_id ? catalogDimensions : { length_cm: Number(selected.length_cm), width_cm: Number(selected.width_cm),
        height_cm: Number(selected.height_cm), shipping_weights: { total_g: Number(selected.weight_g) } },
    },
  };
}

export async function availablePointRewards(db: SupabaseClient) {
  if (process.env.DALUZ_POINT_REWARDS !== "1") return [];
  const { data, error } = await db.rpc("available_point_rewards");
  if (error) throw error;
  return (data ?? []) as PointRewardRow[];
}

export async function resolvePointReward(db: SupabaseClient, id: string | undefined, balance: number) {
  if (!id) return { reward: null, ...await rewardShipment(db) };
  const row = (await availablePointRewards(db)).find(option => option.id === id);
  if (!row || balance < row.points_cost) {
    throw new QuoteError("El producto canjeable se agotó o tu saldo cambió. Revisá tu elección.");
  }
  return {
    reward: { id: row.id, product: row.product_name, variety: row.variety, imageUrl: row.image_url ?? null, points: row.points_cost },
    ...await rewardShipment(db, row),
  };
}

export async function resolveOrderGift(db: SupabaseClient, netProducts: number, selectedId?: string) {
  const enabled = process.env.DALUZ_ORDER_GIFTS === "1";
  const result = enabled ? await db.rpc("available_order_gifts") : { data: [], error: null };
  if (result.error) throw result.error;
  const rows = (result.data ?? []) as GiftRow[];
  const progress = orderGiftProgress(netProducts, rows.map(row => row.threshold));
  const options = rows.filter(row => row.threshold === progress.reached);
  const selected = selectedId ? options.find(row => row.id === selectedId) : undefined;
  if (selectedId && !selected) throw new QuoteError("El regalo elegido cambió. Quitalo y elegí una opción disponible.");

  return {
    gifts: rows.length ? {
      ...progress, options: options.map(row => ({ id: row.id, product: row.product_name, variety: row.variety, imageUrl: row.image_url ?? null })),
      selectedId: selected?.id ?? null,
    } : null,
    ...await rewardShipment(db, selected),
  };
}
