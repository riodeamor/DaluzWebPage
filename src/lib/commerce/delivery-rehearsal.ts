import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export function usesDeliveryRehearsalDatabase() {
  return process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pdxgpfnxsewulpieqdrf.supabase.co";
}

export function deliveryRehearsalEnabled() {
  return process.env.DALUZ_PARCEL_DELIVERY === "1" &&
    process.env.VERCEL_ENV === "preview" && usesDeliveryRehearsalDatabase();
}

export function benefitsRehearsalEnabled() {
  return deliveryRehearsalEnabled() && ["codex/ensayo-puntos-beneficios", "codex/admin-tarifas-postales"].includes(process.env.VERCEL_GIT_COMMIT_REF ?? "");
}

export async function saveDeliveryRehearsal(db: SupabaseClient, input: {
  userId: string; requestId: string; fingerprint: string;
  delivery: object; totals: object; couponCode: string | null;
}) {
  const table = db.from("delivery_rehearsal_orders");
  const { error } = await table.upsert({
    user_id: input.userId, request_id: input.requestId, fingerprint: input.fingerprint,
    delivery: input.delivery, totals: input.totals, coupon_code: input.couponCode,
  }, { onConflict: "user_id,request_id", ignoreDuplicates: true });
  if (error) throw error;
  const { data, error: readError } = await table.select("fingerprint").eq("user_id", input.userId)
    .eq("request_id", input.requestId).single();
  if (readError) throw readError;
  if (data.fingerprint !== input.fingerprint) {
    return NextResponse.json({ error: "Este intento corresponde a otro carrito." }, { status: 409 });
  }
  return NextResponse.json({ method: "delivery_rehearsal", id: input.requestId });
}
