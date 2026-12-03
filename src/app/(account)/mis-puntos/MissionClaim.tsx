"use client";

import { useFormState, useFormStatus } from "react-dom";
import { claimMission } from "./actions";

function ClaimButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="rounded border border-current px-3 py-1.5">
    {pending ? "Revisando…" : "Acreditar puntos"}
  </button>;
}

export default function MissionClaim({ mission }: { mission: string }) {
  const [message, action] = useFormState(claimMission, "");
  return <form action={action} className="space-y-2">
    <input type="hidden" name="mission" value={mission} />
    <ClaimButton />
    <span role="status" className="block text-sm">{message}</span>
  </form>;
}
