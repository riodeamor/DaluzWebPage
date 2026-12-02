import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/auth/helpers";
import { readFreeShippingThreshold } from "@/lib/commerce/free-shipping";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const freeShippingThreshold = await readFreeShippingThreshold(getServiceClient());
    return NextResponse.json({ freeShippingThreshold }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Umbral no disponible" }, { status: 503 });
  }
}
