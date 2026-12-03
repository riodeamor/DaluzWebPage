import type { SupabaseClient } from "@supabase/supabase-js";
import { orderGiftProgress, type OrderGiftThreshold } from "./loyalty";
import { QuoteError } from "./pricing";

type GiftRow = {
  id: string; threshold: OrderGiftThreshold; product_name: string; variety: string | null;
  length_cm: number; width_cm: number; height_cm: number; weight_g: number;
};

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
      ...progress, options: options.map(row => ({ id: row.id, product: row.product_name, variety: row.variety })),
      selectedId: selected?.id ?? null,
    } : null,
    parcelItem: selected && { productId: selected.id, name: selected.product_name, quantity: 1, price: 0 },
    parcelProduct: selected && {
      id: selected.id, name: selected.product_name, status: "active", currency: "ARS", price: 0,
      sku: null, featured_image: null, discount_transfer_percent: null, product_variants: [],
      dimensions: { length_cm: Number(selected.length_cm), width_cm: Number(selected.width_cm),
        height_cm: Number(selected.height_cm), shipping_weights: { total_g: Number(selected.weight_g) } },
    },
  };
}
