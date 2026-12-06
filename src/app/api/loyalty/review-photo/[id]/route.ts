import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleClient } from "@/utils/supabase/server";
import { LOYALTY_MEDIA_BUCKET } from "@/lib/commerce/loyalty-media";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!z.string().uuid().safeParse(params.id).success) return new NextResponse(null, { status: 404 });
  const db = createServiceRoleClient();
  const { data } = await db.from("loyalty_media_submissions")
    .select("image_path,reviews!inner(is_approved)").eq("id", params.id).eq("mission", "review_photo")
    .eq("status", "approved").eq("reviews.is_approved", true).maybeSingle();
  if (!data?.image_path) return new NextResponse(null, { status: 404 });
  const { data: image } = await db.storage.from(LOYALTY_MEDIA_BUCKET).download(data.image_path);
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(image, { headers: { "Content-Type": image.type || "application/octet-stream",
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
