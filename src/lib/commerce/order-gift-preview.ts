import { z } from "zod";
import { orderGiftProgress } from "./loyalty";

const giftCatalog = z.array(z.object({
  threshold: z.union([z.literal(45_000), z.literal(88_000)]),
  product: z.string().trim().min(1).max(120),
  variety: z.string().trim().min(1).max(120).optional(),
})).max(30);

export function previewOrderGifts(netProducts: number, config: string | undefined) {
  if (!config) return null;
  let json: unknown;
  try {
    json = JSON.parse(config);
  } catch {
    return null;
  }
  const parsed = giftCatalog.safeParse(json);
  if (!parsed.success || !parsed.data.length) return null;
  const progress = orderGiftProgress(netProducts, parsed.data.map(option => option.threshold));
  const visibleLevel = progress.reached ?? progress.next;
  return {
    ...progress,
    options: parsed.data.filter(option => option.threshold === visibleLevel),
  };
}
