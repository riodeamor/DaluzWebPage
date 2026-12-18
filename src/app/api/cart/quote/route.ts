import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/auth/helpers";
import { createClient } from "@/utils/supabase/server";
import { quoteSchema } from "@/lib/commerce/schemas";
import { quoteCart } from "@/lib/commerce/quote";
import { previewOrderGifts } from "@/lib/commerce/order-gift-preview";
import { QuoteError, ShippingCoordinationError } from "@/lib/commerce/pricing";
import { CheckoutCatalogError } from "@/lib/payments/checkout-catalog";
export async function POST(request: Request) {
  try {
    const parsed = quoteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Datos de carrito inválidos." }, { status: 400 });
    let userId: string | undefined;
    if (parsed.data.standaloneRewardIds || parsed.data.pointRewardId || (process.env.DALUZ_LOYALTY_DISCOUNTS === "1" && parsed.data.paymentMethod === "bank_transfer")) {
      const { data } = await (await createClient()).auth.getUser();
      userId = data.user?.id;
    }
    const { quote } = await quoteCart(getServiceClient(), parsed.data, userId);
    const giftPreview = !parsed.data.standaloneRewardIds && process.env.VERCEL_ENV === "preview"
      ? previewOrderGifts(quote.netProducts, process.env.DALUZ_ORDER_GIFT_PREVIEW)
      : null;
    return NextResponse.json({ quote: { ...quote, giftPreview } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ShippingCoordinationError) return NextResponse.json({ error: error.message, shippingToCoordinate: true }, { status: 409 });
    if (error instanceof QuoteError || error instanceof CheckoutCatalogError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("Cart quote failed", error);
    return NextResponse.json({ error: "No pudimos calcular la compra. Intentá nuevamente." }, { status: 503 });
  }
}
