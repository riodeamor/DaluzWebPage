import { z } from "zod";
import { cartItemSchema } from "@/lib/validations/checkout.schema";
export const couponSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(40).regex(/^[A-Z0-9_-]+$/),
  type: z.enum(["percent", "fixed"]), value: z.number().finite().positive().multipleOf(0.01).max(999999999),
  minimum_purchase: z.number().finite().nonnegative().multipleOf(0.01).max(999999999).default(0),
  expires_at: z.string().datetime({ offset: true }).nullable().default(null),
  usage_limit: z.number().int().positive().nullable().default(null),
  is_active: z.boolean().default(true), combinable_con_transferencia: z.boolean().default(true),
}).refine(c => c.type !== "percent" || c.value <= 100, "El porcentaje no puede superar 100.");
export const announcementSchema = z.object({
  kind: z.enum(["general", "free_shipping"]).default("general"),
  message: z.string().trim().min(1).max(500),
  link: z.string().trim().max(2000).nullable().default(null).refine(link => !link || (/^\/(?!\/)/.test(link) && !/[\\\s]/.test(link)) || /^https:\/\/[^\s\\]+$/i.test(link), "Usá un enlace interno o HTTPS."),
  is_active: z.boolean().default(true), sort_order: z.number().int().min(0).max(10000).default(0),
});
export const quoteSchema = z.object({
  items: z.array(cartItemSchema).max(100),
  postalCode: z.string().trim().max(12).optional(),
  deliveryServiceId: z.string().uuid().optional(),
  standaloneRewardIds: z.array(z.string().uuid()).min(1).max(10).optional(),
  pointRewardId: z.string().uuid().optional(),
  orderGiftId: z.string().uuid().optional(),
  loyaltyPoints: z.number().int().min(0).max(1500).multipleOf(100).optional(),
  couponCode: z.string().trim().toUpperCase().max(40).optional(),
  paymentMethod: z.enum(["mercadopago", "bank_transfer"]).default("mercadopago"),
}).refine(input => input.standaloneRewardIds
  ? !input.items.length && input.paymentMethod === "bank_transfer" && !input.couponCode
    && !input.pointRewardId && !input.orderGiftId && !input.loyaltyPoints
  : input.items.length > 0, "Revisá los productos y el medio de pago del pedido.");
