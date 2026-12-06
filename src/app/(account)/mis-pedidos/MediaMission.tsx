"use client";

import { useState, type FormEvent } from "react";

type Kind = "review_photo" | "product_story";
type Status = "pending" | "approved" | "rejected";

export default function MediaMission({ orderId, productId, mission, status, points }: {
  orderId: string; productId: string; mission: Kind; status?: Status; points: number;
}) {
  const [state, setState] = useState(status);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const photo = mission === "review_photo";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const response = await fetch("/api/loyalty/evidence", { method: "POST", body: new FormData(event.currentTarget) });
      const result = await response.json();
      setMessage(result.message);
      if (response.ok) setState("pending");
    } catch {
      setMessage("No pudimos enviar la misión. Intentá nuevamente.");
    } finally {
      setPending(false);
    }
  }
  return <details className="space-y-2">
    <summary className="cursor-pointer underline">{photo ? "Agregá una foto a tu reseña" : "Mostrá cómo lo usás"} · +{points} puntos</summary>
    {state === "approved" ? <span>Puntos acreditados</span> : state === "pending" ? <span>Pendiente de revisión</span>
      : <form className="space-y-2" onSubmit={submit}>
        <input type="hidden" name="orderId" value={orderId} />
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="mission" value={mission} />
        {state === "rejected" && <p>La evidencia anterior no fue aprobada. Podés enviarla de nuevo.</p>}
        <p>{photo
          ? "Subí una foto propia del producto. Si se aprueba, se muestra junto a tu reseña."
          : "Compartí una historia con una foto o un video propio del producto en uso y etiquetá a Da Luz. Si tu cuenta es privada, adjuntá una captura."}</p>
        {!photo && <label className="block">Tu usuario de Instagram <input className="block rounded border p-1" name="instagram" maxLength={31} /></label>}
        <label className="block">{photo ? "Foto de la reseña" : "Captura privada de la historia"}
          <input className="block max-w-full" type="file" name="photo" accept="image/jpeg,image/png,image/webp" required={photo} />
        </label>
        <button type="submit" className="rounded border px-2 py-1" disabled={pending}>
          {pending ? "Enviando…" : photo ? "Enviar foto" : "Ya la compartí"}
        </button>
      </form>}
    <span role="status" className="block">{message}</span>
  </details>;
}
