import { z } from "zod";

export const cartItemSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().nullable().optional(),
  name: z.string().min(1),
  price: z.number().positive(),
  quantity: z.number().int().positive(),
  image: z.string().optional(),
  size: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
});

export const customerInfoSchema = z.object({
  email: z.string().email("A valid email is required"),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  addressNumber: z
    .string({ required_error: "Address number is required" })
    .min(1, "Address number is required"),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
  notes: z.string().optional(),
});

export const checkoutPayloadSchema = z.object({
  items: z.array(cartItemSchema).max(100),
  customerInfo: customerInfoSchema,
  // .default protege a clientes cacheados que todavia no mandan el campo:
  // siguen funcionando por MercadoPago en vez de romper.
  paymentMethod: z.enum(["mercadopago", "bank_transfer"]).default("mercadopago"),
  standaloneRewardIds: z.array(z.string().uuid()).min(1).max(10).optional(),
  pointRewardId: z.string().uuid().optional(),
  orderGiftId: z.string().uuid().optional(),
  loyaltyPoints: z.number().int().min(0).max(1500).multipleOf(100).optional(),
  couponCode: z.string().trim().toUpperCase().max(40).optional(),
  checkoutRequestId: z.string().uuid().optional(),
  deliveryServiceId: z.string().uuid().optional(),
  deliveryQuoteToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  expectedTotal: z.number().finite().nonnegative().optional(),
}).refine(input => input.standaloneRewardIds
  ? !input.items.length && input.paymentMethod === "bank_transfer" && !input.couponCode
    && !input.pointRewardId && !input.orderGiftId && !input.loyaltyPoints
  : input.items.length > 0, "Revisá los productos y el medio de pago del pedido.");

export type CheckoutPayload = z.infer<typeof checkoutPayloadSchema>;
