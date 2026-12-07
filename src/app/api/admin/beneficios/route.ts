import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getServiceClient, requireAdmin } from "@/lib/auth/helpers";
import { ORDER_GIFT_THRESHOLDS, PRODUCT_REWARD_LEVELS } from "@/lib/commerce/loyalty";

export const dynamic = "force-dynamic";

function isBenefitImage(url: string) {
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!project) return false;
  const prefix = new URL("/storage/v1/object/public/product-images/benefits/", project).href;
  return url.startsWith(prefix) && /^[a-f0-9-]{36}\.webp$/.test(url.slice(prefix.length));
}

async function uploadPhoto(request: Request) {
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!file || typeof file === "string" || file.type !== "image/webp" || file.size >= 800 * 1024) {
    return NextResponse.json({ error: "Elegí una imagen WebP de menos de 800 KB." }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
    return NextResponse.json({ error: "El archivo no es una imagen WebP válida." }, { status: 400 });
  }
  const bucket = getServiceClient().storage.from("product-images");
  const path = `benefits/${randomUUID()}.webp`;
  const { error } = await bucket.upload(path, bytes, { contentType: "image/webp", upsert: false });
  if (error) return fail();
  return NextResponse.json({ url: bucket.getPublicUrl(path).data.publicUrl }, { status: 201 });
}

const option = z.object({
  kind: z.enum(["gift", "reward"]),
  level: z.number().int(),
  product_name: z.string().trim().min(1).max(120),
  image_url: z.string().url().refine(isBenefitImage).nullable().optional(),
  variety: z.string().trim().max(120).nullable(),
  units: z.number().int().min(0).max(2147483647),
  weight_g: z.number().int().positive().max(2147483647),
  length_cm: z.number().finite().positive(),
  width_cm: z.number().finite().positive(),
  height_cm: z.number().finite().positive(),
}).refine(({ kind, level }) =>
  (kind === "gift" ? ORDER_GIFT_THRESHOLDS : PRODUCT_REWARD_LEVELS).some(value => value === level),
  "Elegí un monto o puntaje válido.",
);

const idSchema = z.string().uuid();
const fail = () => NextResponse.json({ error: "No pudimos completar la operación." }, { status: 500 });
const invalid = () => NextResponse.json({ error: "Revisá el nombre, nivel, unidades, peso y medidas." }, { status: 400 });
const missing = () => NextResponse.json({ error: "La opción ya no existe." }, { status: 404 });

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const db = getServiceClient();
  const { data, error } = await db.from("order_gift_options").select("*").order("product_name").order("id");
  if (error) return fail();

  try {
    const items = await Promise.all(data.map(async row => {
      const orders = db.from("orders").select("id", { head: true, count: "exact" })
        .or("status.not.in.(failed,cancelled,refunded),payment_status.in.(paid,refunded,partially_refunded)");
      const { count, error: countError } = row.threshold != null
        ? await orders.eq("order_gift->>id", row.id)
        : await orders.or(`point_reward->>id.eq.${row.id},standalone_point_rewards.cs.${JSON.stringify([{ id: row.id }])}`);
      if (countError || count == null) throw new Error("No se pudo consultar el stock reservado");
      return { ...row, available: Math.max(0, row.units - count) };
    }));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail();
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) return uploadPhoto(request);
  const parsed = option.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid();
  const { kind, level, ...fields } = parsed.data;
  const { error } = await getServiceClient().from("order_gift_options").insert({
    ...fields, is_active: false,
    threshold: kind === "gift" ? level : null, points_cost: kind === "reward" ? level : null,
  });
  return error ? fail() : NextResponse.json({ success: true }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null);
  const id = idSchema.safeParse(body?.id);
  if (!id.success) return invalid();
  const db = getServiceClient();
  const status = z.object({ id: idSchema, is_active: z.boolean() }).strict().safeParse(body);
  if (status.success) {
    const { data, error } = await db.from("order_gift_options").update({ is_active: status.data.is_active })
      .eq("id", id.data).select("id").maybeSingle();
    return error ? fail() : data ? NextResponse.json({ success: true }) : missing();
  }

  const parsed = option.safeParse(body);
  if (!parsed.success) return invalid();
  const { kind, level, ...fields } = parsed.data;
  // Preserve the kind so existing orders keep counting against the option.
  const query = db.from("order_gift_options").update({
    ...fields, threshold: kind === "gift" ? level : null, points_cost: kind === "reward" ? level : null,
  }).eq("id", id.data);
  const { data, error } = await (kind === "gift" ? query.is("points_cost", null) : query.is("threshold", null))
    .select("id").maybeSingle();
  return error ? fail() : data ? NextResponse.json({ success: true }) : missing();
}
