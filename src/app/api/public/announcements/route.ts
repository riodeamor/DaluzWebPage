import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export const dynamic = "force-dynamic";
export async function GET() {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  const { data, error } = await db.from("announcements")
    .select("id,message,link,sort_order,kind").eq("is_active", true).order("sort_order").order("id");
  if (error) return NextResponse.json({ error: "Avisos no disponibles." }, { status: 503 });
  return NextResponse.json({ announcements: data }, { headers: { "Cache-Control": "no-store" } });
}
