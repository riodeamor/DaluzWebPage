import type { MissionPoints } from "./mission-points.server";

export const LOYALTY_MISSIONS = [
  { id: "verified_email", title: "Verificá tu correo", description: "Confirmá el correo asociado a tu cuenta." },
  { id: "profile_photo", title: "Subí tu foto de perfil", description: "Cargá una foto desde tu perfil." },
  { id: "purchase_review", title: "Reseñá un producto que compraste", description: "Sumá puntos por cada producto de un pedido entregado cuando se apruebe tu reseña, con cualquier calificación." },
] as const;

export function configuredLoyaltyMissions(points: MissionPoints) {
  return LOYALTY_MISSIONS.flatMap(mission => points[mission.id] > 0
    ? [{ ...mission, points: points[mission.id] }] : []);
}
