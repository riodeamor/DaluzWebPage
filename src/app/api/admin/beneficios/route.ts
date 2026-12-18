import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getServiceClient, requireAdmin } from "@/lib/auth/helpers";
import { ORDER_GIFT_THRESHOLDS, PRODUCT_REWARD_LEVELS } from "@/lib/commerce/loyalty";

import { readShippingSpec } from "@/lib/products/shipping-spec";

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

const commonOption = z.object({
  kind: z.enum(["gift", "reward"]),
  level: z.number().int(),
  image_url: z.string().url().refine(isBenefitImage).nullable().optional(),
  units: z.number().int().min(0).max(2147483647),
});
const option = z.union([commonOption.extend({
  catalog_product_id: z.string().uuid(),
}), commonOption.extend({
  catalog_product_id: z.undefined().optional(),
  product_name: z.string().trim().min(1).max(120),
  variety: z.string().trim().max(120).nullable(),
  weight_g: z.number().int().positive().max(2147483647),
  length_cm: z.number().finite().positive(),
  width_cm: z.number().finite().positive(),
  height_cm: z.number().finite().positive(),
})]).refine(({ kind, level }) =>
  (kind === "gift" ? ORDER_GIFT_THRESHOLDS : PRODUCT_REWARD_LEVELS).some(value => value === level),
  "Elegí un monto o puntaje válido.",
);

const idSchema = z.string().uuid();
const fail = () => NextResponse.json({ error: "No pudimos completar la operación." }, { status: 500 });
const invalid = () => NextResponse.json({ error: "Revisá el nombre, nivel, unidades, peso y medidas." }, { status: 400 });
const missing = () => NextResponse.json({ error: "La opción ya no existe." }, { status: 404 });

const catalogFields = "id,name,slug,dimensions";

function findProduct(db: ReturnType<typeof getServiceClient>, id: string) {
  return db.from("products").select(catalogFields).eq("id", id).maybeSingle();
}

async function catalog(db: ReturnType<typeof getServiceClient>) {
  const products = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("products").select(catalogFields)
      .order("name").order("id").range(offset, offset + pageSize - 1);
    if (error) return fail();
    products.push(...data.map(product => ({
      id: product.id, name: product.name, slug: product.slug, shipping: readShippingSpec(product.dimensions, null),
    })));
    if (data.length < pageSize) break;
  }
  return NextResponse.json({ products }, { headers: { "Cache-Control": "no-store" } });
}

async function optionFields(db: ReturnType<typeof getServiceClient>, fields: Omit<z.infer<typeof option>, "kind" | "level">) {
  if (!fields.catalog_product_id) return fields;
  const { data, error } = await findProduct(db, fields.catalog_product_id);
  if (error) return fail();
  if (!data) return NextResponse.json({ error: "El producto del catálogo ya no existe." }, { status: 400 });
  return { ...fields, product_name: data.name, variety: null, weight_g: null, length_cm: null, width_cm: null, height_cm: null };
}

export async function GET(request?: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const db = getServiceClient();
  if (request && new URL(request.url).searchParams.has("catalogo")) return catalog(db);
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
  const db = getServiceClient();
  const resolved = await optionFields(db, fields);
  if (resolved instanceof Response) return resolved;
  const { error } = await db.from("order_gift_options").insert({
    ...resolved, is_active: false,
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
    if (status.data.is_active) {
      const { data: saved, error: lookupError } = await db.from("order_gift_options")
        .select("catalog_product_id").eq("id", id.data).maybeSingle();
      if (lookupError) return fail();
      if (!saved) return missing();
      if (saved.catalog_product_id) {
        const { data: product, error: productError } = await findProduct(db, saved.catalog_product_id);
        if (productError) return fail();
        if (!readShippingSpec(product?.dimensions, null)) {
          return NextResponse.json({ error: "Completá el peso y las medidas en Productos antes de activar." }, { status: 400 });
        }
      }
    }
    const { data, error } = await db.from("order_gift_options").update({ is_active: status.data.is_active })
      .eq("id", id.data).select("id").maybeSingle();
    return error ? fail() : data ? NextResponse.json({ success: true }) : missing();
  }

  const parsed = option.safeParse(body);
  if (!parsed.success) return invalid();
  const { kind, level, ...fields } = parsed.data;
  const resolved = await optionFields(db, fields);
  if (resolved instanceof Response) return resolved;
  if (fields.catalog_product_id) {
    const { data: saved, error } = await db.from("order_gift_options")
      .select("catalog_product_id,is_active").eq("id", id.data).maybeSingle();
    if (error) return fail();
    if (!saved) return missing();
    if (saved.catalog_product_id && saved.catalog_product_id !== fields.catalog_product_id) {
      return NextResponse.json({ error: "Creá otra opción para un producto distinto." }, { status: 400 });
    }
    if (!saved.catalog_product_id && saved.is_active) {
      return NextResponse.json({ error: "Pausá la opción antes de vincularla al catálogo." }, { status: 400 });
    }
  }
  // Preserve the kind so existing orders keep counting against the option.
  const query = db.from("order_gift_options").update({
    ...resolved, threshold: kind === "gift" ? level : null, points_cost: kind === "reward" ? level : null,
  }).eq("id", id.data);
  const { data, error } = await (kind === "gift" ? query.is("points_cost", null) : query.is("threshold", null))
    .select("id").maybeSingle();
  return error ? fail() : data ? NextResponse.json({ success: true }) : missing();
}
