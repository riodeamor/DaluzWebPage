"use server";

import { readMissionPoints } from "@/lib/commerce/mission-points.server";

import { createClient, createServiceRoleClient } from "@/utils/supabase/server";
import { configuredLoyaltyMissions } from "@/lib/commerce/loyalty-missions";
import { revalidatePath } from "next/cache";

export async function claimMission(_state: string, formData: FormData): Promise<string> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return "Iniciá sesión para sumar tus puntos.";
  const points = await readMissionPoints().catch(() => null);
  if (!points) return "No pudimos consultar el puntaje. Intentá nuevamente.";
  const mission = configuredLoyaltyMissions(points).find(option => option.id === formData.get("mission"));
  if (!mission) return "Esta misión todavía no está disponible.";

  const { data, error } = await createServiceRoleClient().rpc("claim_loyalty_mission", {
    p_user_id: user.id, p_mission: mission.id, p_points: mission.points,
  });
  if (error) return "No pudimos revisar la misión. Intentá nuevamente.";
  revalidatePath("/mis-puntos");
  return Number(data) > 0
    ? `Sumaste ${data} puntos.`
    : "Todavía no hay puntos nuevos para acreditar por esta misión.";
}
