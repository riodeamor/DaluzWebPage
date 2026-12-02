import type { SupabaseClient } from "@supabase/supabase-js";

export async function readFreeShippingThreshold(db: SupabaseClient): Promise<number | null> {
  const { data, error } = await db.from("system_config")
    .select("config_value").eq("config_key", "free_shipping_threshold").maybeSingle();
  if (error) throw error;
  const value = data?.config_value;
  if (value == null) return null;
  const amount = typeof value === "number" || (typeof value === "string" && value.trim())
    ? Number(value)
    : NaN;
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Umbral de envío gratis inválido.");
  return amount;
}
