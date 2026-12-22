"use client";

import Link from "next/link";
import { useState } from "react";
import { useCart } from "@/contexts/CartContext";

type RewardOption = { id: string; product_name: string; variety: string | null; points_cost: number; image_url?: string | null };

export default function PointRewardPicker({ options, balance, standaloneEnabled }: { options: RewardOption[]; balance: number; standaloneEnabled: boolean }) {
  const { pointRewardId, setPointRewardId, itemCount, setCartOpen } = useCart();
  const [standaloneIds, setStandaloneIds] = useState<string[]>([]);
  const standaloneTotal = options.reduce((total, option) => standaloneIds.includes(option.id) ? total + option.points_cost : total, 200);
  const checkoutParams = new URLSearchParams(standaloneIds.map(id => ["canje", id]));
  const format = new Intl.NumberFormat("es-AR");
  return (
    <div className="space-y-3"><ul className="flex snap-x gap-3 overflow-x-auto pb-2" aria-label="Productos canjeables">
      {options.map(option => {
        const selected = pointRewardId === option.id;
        const missing = Math.max(0, option.points_cost - balance);
        return <li key={option.id} className="daluz-benefit-card w-[min(15rem,85%)] shrink-0 snap-start space-y-2 p-4">
          {option.image_url && <img src={option.image_url} alt="" loading="lazy" className="aspect-[4/3] w-full rounded-md object-cover" />}
          <strong className="block">{option.product_name}</strong>
          {option.variety && <span className="block">{option.variety}</span>}
          <span className="daluz-benefit-tag">{format.format(option.points_cost)} puntos</span>
          {missing > 0
            ? <span className="block text-sm">Te faltan {format.format(missing)} puntos</span>
            : <button type="button" aria-pressed={selected} className="daluz-benefit-action"
                onClick={() => {
                  setPointRewardId(selected ? "" : option.id);
                  if (!selected && itemCount > 0) setCartOpen(true);
                }}>
                {selected ? "Quitar de mi próximo pedido" : "Agregar a mi próximo pedido"}
              </button>}
          {standaloneEnabled && <label className="flex items-center gap-2">
            <input type="checkbox" checked={standaloneIds.includes(option.id)}
              disabled={!standaloneIds.includes(option.id) && (standaloneIds.length >= 10 || standaloneTotal + option.points_cost > balance)}
              onChange={event => setStandaloneIds(previous => event.target.checked ? [...previous, option.id] : previous.filter(id => id !== option.id))} />
            Pedir por separado
          </label>}
        </li>;
      })}
    </ul>
    {standaloneEnabled && standaloneIds.length > 0 && <div className="space-y-2">
      <p>{format.format(standaloneTotal)} puntos, incluidos 200 por preparación. Pagás el envío por transferencia.</p>
      <Link className="daluz-benefit-action" href={`/checkout?${checkoutParams}`}>Pedir solo mis canjes</Link>
    </div>}
    </div>
  );
}
