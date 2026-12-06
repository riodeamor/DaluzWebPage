export const LOYALTY_MISSIONS = [
  { id: "verified_email", title: "Verificá tu correo", description: "Confirmá el correo asociado a tu cuenta." },
  { id: "profile_photo", title: "Subí tu foto de perfil", description: "Cargá una foto desde tu perfil." },
  { id: "purchase_review", title: "Reseñá un producto que compraste", description: "Sumá puntos por cada producto de un pedido entregado cuando se apruebe tu reseña, con cualquier calificación." },
] as const;

const configuration = {
  verified_email: "DALUZ_LOYALTY_MISSION_EMAIL_POINTS",
  profile_photo: "DALUZ_LOYALTY_MISSION_PHOTO_POINTS",
  purchase_review: "DALUZ_LOYALTY_MISSION_REVIEW_POINTS",
} as const;

export function configuredLoyaltyMissions() {
  return LOYALTY_MISSIONS.flatMap(mission => {
    const points = Number(process.env[configuration[mission.id]]);
    return Number.isInteger(points) && points > 0 && points <= 1500 ? [{ ...mission, points }] : [];
  });
}
