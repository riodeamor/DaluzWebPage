"use client";

import { useCart } from "@/contexts/CartContext";

type RewardOption = { id: string; product_name: string; variety: string | null; points_cost: number };

export default function PointRewardPicker({ options, balance }: { options: RewardOption[]; balance: number }) {
  const { pointRewardId, setPointRewardId, itemCount, setCartOpen } = useCart();
  const format = new Intl.NumberFormat("es-AR");
  return (
    <ul className="flex snap-x gap-3 overflow-x-auto pb-2" aria-label="Productos canjeables">
      {options.map(option => {
        const selected = pointRewardId === option.id;
        const missing = Math.max(0, option.points_cost - balance);
        return <li key={option.id} className="min-w-48 shrink-0 snap-start space-y-2 rounded-lg border border-[#7d1d2b]/30 p-4">
          <strong>{option.product_name}</strong>
          {option.variety && <span className="block">{option.variety}</span>}
          <span className="block">{format.format(option.points_cost)} puntos</span>
          {missing > 0
            ? <span className="block text-sm">Te faltan {format.format(missing)} puntos</span>
            : <button type="button" aria-pressed={selected} className="rounded border border-current px-3 py-1.5"
                onClick={() => {
                  setPointRewardId(selected ? "" : option.id);
                  if (!selected && itemCount > 0) setCartOpen(true);
                }}>
                {selected ? "Quitar de mi próximo pedido" : "Agregar a mi próximo pedido"}
              </button>}
        </li>;
      })}
    </ul>
  );
}
