import { z } from "zod";
import { createServiceRoleClient } from "@/utils/supabase/server";

export const MISSION_POINTS_CONFIG_KEY = "loyalty_mission_points";
export const MISSION_POINT_FIELDS = [
  { id: "verified_email", title: "Verificar el correo", env: "DALUZ_LOYALTY_MISSION_EMAIL_POINTS" },
  { id: "profile_photo", title: "Subir una foto de perfil", env: "DALUZ_LOYALTY_MISSION_PHOTO_POINTS" },
  { id: "purchase_review", title: "Reseñar un producto comprado", env: "DALUZ_LOYALTY_MISSION_REVIEW_POINTS" },
  { id: "review_photo", title: "Agregar una foto a la reseña", env: "DALUZ_LOYALTY_REVIEW_PHOTO_POINTS" },
  { id: "product_story", title: "Compartir una historia con el producto en uso", env: "DALUZ_LOYALTY_STORY_POINTS" },
] as const;

const award = z.number().int().min(0).max(1500);
export const missionPointsSchema = z.object({
  verified_email: award,
  profile_photo: award,
  purchase_review: award,
  review_photo: award,
  product_story: award,
}).strict();
export type MissionPoints = z.infer<typeof missionPointsSchema>;

export function resolveMissionPoints(saved: unknown, environment: NodeJS.ProcessEnv = process.env): MissionPoints {
  const overrides = saved === undefined ? {} : missionPointsSchema.partial().parse(saved);
  return missionPointsSchema.parse(Object.fromEntries(MISSION_POINT_FIELDS.map(({ id, env }) => {
    const fallback = award.safeParse(Number(environment[env]));
    return [id, overrides[id] ?? (fallback.success ? fallback.data : 0)];
  })));
}

export async function readMissionPoints(db = createServiceRoleClient()): Promise<MissionPoints> {
  const { data, error } = await db.from("system_config").select("config_value")
    .eq("config_key", MISSION_POINTS_CONFIG_KEY).maybeSingle();
  if (error) throw error;
  return resolveMissionPoints(data ? data.config_value : undefined);
}
