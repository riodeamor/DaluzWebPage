import { readMissionPoints } from "@/lib/commerce/mission-points.server";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createServiceRoleClient } from "@/utils/supabase/server";
import { evidenceImageType, LOYALTY_MEDIA_BUCKET } from "@/lib/commerce/loyalty-media";

export async function POST(request: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ message: "Iniciá sesión." }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const orderId = z.string().uuid().safeParse(form?.get("orderId"));
  const productId = z.string().uuid().safeParse(form?.get("productId"));
  const mission = z.enum(["review_photo", "product_story"]).safeParse(form?.get("mission"));
  if (!orderId.success || !productId.success || !mission.success) {
    return NextResponse.json({ message: "Datos de misión inválidos." }, { status: 400 });
  }
  const missionPoints = await readMissionPoints().catch(() => null);
  if (!missionPoints) return NextResponse.json({ message: "No pudimos consultar el puntaje. Intentá nuevamente." }, { status: 503 });
  const points = missionPoints[mission.data];
  if (!points) return NextResponse.json({ message: "La misión todavía no está disponible." }, { status: 404 });
  const photo = form?.get("photo");
  const file = photo instanceof Blob && photo.size > 0 ? photo : null;
  const rawHandle = String(form?.get("instagram") ?? "").trim().replace(/^@/, "");
  const handle = mission.data === "product_story" ? rawHandle : "";
  if ((handle && !/^[a-zA-Z0-9._]{1,30}$/.test(handle)) || (!file && (!handle || mission.data === "review_photo"))) {
    return NextResponse.json({ message: "Adjuntá una foto o indicá tu usuario de Instagram, según la misión." }, { status: 400 });
  }
  if (file && file.size > 3500000) return NextResponse.json({ message: "La imagen debe pesar hasta 3,5 MB." }, { status: 413 });
  const contentType = file ? evidenceImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) : null;
  if (file && !contentType) return NextResponse.json({ message: "Usá una imagen JPG, PNG o WebP." }, { status: 400 });

  const db = createServiceRoleClient();
  const { data: order } = await db.from("orders").select("id").eq("id", orderId.data)
    .eq("user_id", user.id).eq("status", "delivered").eq("payment_status", "paid").maybeSingle();
  const { data: line } = order ? await db.from("order_items").select("id").eq("order_id", orderId.data)
    .eq("product_id", productId.data).gt("quantity", 0).limit(1).maybeSingle() : { data: null };
  if (!line) return NextResponse.json({ message: "Esta misión necesita una compra pagada y entregada de ese producto." }, { status: 403 });

  let reviewId: string | null = null;
  if (mission.data === "review_photo") {
    const { data: review } = await db.from("reviews").select("id").eq("product_id", productId.data).eq("user_id", user.id).maybeSingle();
    if (!review) return NextResponse.json({ message: "Primero publicá una reseña de este producto." }, { status: 409 });
    reviewId = review.id;
  }

  const lookup = await db.from("loyalty_media_submissions").select("id,status,image_path")
    .eq("user_id", user.id).eq("product_id", productId.data).eq("mission", mission.data).maybeSingle();
  if (lookup.error) return NextResponse.json({ message: "No pudimos consultar tu misión." }, { status: 503 });
  const previous = lookup.data;
  if (previous && previous.status !== "rejected") {
    return NextResponse.json({ message: previous.status === "approved" ? "La misión ya fue acreditada." : "La misión ya está en revisión." }, { status: 409 });
  }

  const bucket = db.storage.from(LOYALTY_MEDIA_BUCKET);
  const path = file && contentType ? `${user.id}/${randomUUID()}` : null;
  if (path && file && contentType) {
    const { error } = await bucket.upload(path, file, { contentType });
    if (error) return NextResponse.json({ message: "No pudimos subir la imagen." }, { status: 503 });
  }
  const values = {
    user_id: user.id, order_id: orderId.data, product_id: productId.data, mission: mission.data,
    image_path: path, instagram_handle: handle || null, review_id: reviewId, points, status: "pending",
  };
  const result = previous
    ? await db.from("loyalty_media_submissions").update(values).eq("id", previous.id).eq("status", "rejected").select("id").maybeSingle()
    : await db.from("loyalty_media_submissions").insert(values).select("id").single();
  if (result.error || !result.data) {
    if (path) await bucket.remove([path]);
    return NextResponse.json({ message: "No pudimos registrar la misión. Revisá si ya está en revisión." }, { status: 409 });
  }
  if (previous?.image_path) await bucket.remove([previous.image_path]);
  return NextResponse.json({ message: "Enviada. Te avisaremos en Mis pedidos cuando se revise." }, { status: 201 });
}
