import { NextResponse } from "next/server";
import { getServiceClient, requireAdmin } from "@/lib/auth/helpers";
import { MISSION_POINTS_CONFIG_KEY, MISSION_POINT_FIELDS, missionPointsSchema, readMissionPoints } from "@/lib/commerce/mission-points.server";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  try {
    const points = await readMissionPoints(getServiceClient());
    const fields = MISSION_POINT_FIELDS.map(({ id, title }) => ({ id, title }));
    return NextResponse.json({ points, fields }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No pudimos consultar los puntajes de las misiones." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = missionPointsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ingresá un número entero entre 0 y 1500 para cada misión." }, { status: 400 });
  }
  const { error } = await getServiceClient().from("system_config").upsert({
    config_key: MISSION_POINTS_CONFIG_KEY,
    config_value: parsed.data,
    value_type: "json",
    category: "general",
    description: "Puntajes de las misiones de beneficios",
    is_public: false,
    is_sensitive: false,
    last_modified_by: auth.user.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "config_key" });
  if (error) return NextResponse.json({ error: "No pudimos guardar los puntajes." }, { status: 503 });
  return NextResponse.json({ points: parsed.data });
}
