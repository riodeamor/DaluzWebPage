import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { CheckoutProduct } from "@/lib/payments/checkout-catalog";
import type { CartItem } from "@/lib/services/checkout.service";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  threshold: "5000",
  zone: { id: "zone1", name: "Córdoba", is_active: true, regional_rate: 500 as number | null, carrier_id: null },
  fallbackRate: null as number | null,
  existingOrder: null as Record<string, unknown> | null,
  dbError: null as Record<string, unknown> | null,
  coupon: null as Record<string, unknown> | null,
  couponAvailable: true,
  reserveError: null as Record<string, unknown> | null,
  rpc: vi.fn(),
  findManyByIds: vi.fn(),
  createOrder: vi.fn(),
  createOrderItems: vi.fn(),
  createMercadoPagoPreference: vi.fn(),
  markOrderFailed: vi.fn(),
  getConfigs: vi.fn(),
  findByIdWithItems: vi.fn(),
  sendBankTransferInstructions: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("next/headers", () => ({ cookies: () => ({ get: vi.fn() }) }));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/lib/auth/helpers", () => {
  const getServiceClient = () => ({
    rpc: mocks.rpc,
    from: (table: string) => {
      let regionKey: string | undefined;
      const builder = {
        select: () => builder, eq: (key: string, value: string) => { if (key === "region_key") regionKey = value; return builder; },
        update: (values: { config_value?: string }) => {
          if (table === "system_config" && values.config_value !== undefined) mocks.threshold = values.config_value;
          return builder;
        },
        maybeSingle: async () => ({ data: table === "system_config" ? { config_value: mocks.threshold, category: "ecommerce", value_type: "number", is_sensitive: false } : mocks.existingOrder, error: mocks.dbError }),
        single: async () => ({ data: table === "coupons" ? mocks.coupon : regionKey === "respaldo" ? { ...mocks.zone, is_active: true, regional_rate: mocks.fallbackRate } : mocks.zone, error: null }),
        then: (resolve: (result: unknown) => unknown) => resolve({ data: null, error: null }),
      };
      return builder;
    },
  });
  return {
    getServiceClient,
    requireAdmin: async () => ({ ok: true, user: { id: "admin" }, supabase: getServiceClient() }),
  };
});
vi.mock("@/lib/repositories/products.repository", () => ({
  ProductsRepository: class { findManyByIds = mocks.findManyByIds; },
}));
vi.mock("@/lib/repositories/orders.repository", () => ({
  OrdersRepository: class { findByIdWithItems = mocks.findByIdWithItems; },
}));
vi.mock("@/lib/repositories/system.repository", () => ({
  SystemRepository: class { getConfigs = mocks.getConfigs; },
}));
vi.mock("@/lib/services/checkout.service", () => ({
  CheckoutService: class {
    createOrder = mocks.createOrder;
    createOrderItems = mocks.createOrderItems;
    createMercadoPagoPreference = mocks.createMercadoPagoPreference;
    markOrderFailed = mocks.markOrderFailed;
  },
}));
vi.mock("@/lib/email/notifications", () => ({
  EmailNotificationService: { sendBankTransferInstructions: mocks.sendBankTransferInstructions },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

import { POST } from "./route";
import { PUT as updateConfig } from "@/app/api/admin/system/config/route";
import { POST as quoteCart } from "@/app/api/cart/quote/route";
import { GET as getShippingPolicy } from "@/app/api/public/shipping-policy/route";

const product: CheckoutProduct = {
  id: "p1", name: "Formula", status: "active", currency: "ARS", price: 1000,
  sku: "SKU-1", featured_image: null, discount_transfer_percent: 10,
  product_variants: [],
};
const item = { productId: "p1", name: "Untrusted", price: 1000, quantity: 2 };
const customerInfo = { email: "test@example.com", addressNumber: "123", postalCode: "5000" };
const canonicalItem = {
  productId: "p1", variantId: null, name: "Formula", price: 1000,
  quantity: 2, image: undefined, size: null, sku: "SKU-1",
};

function request(paymentMethod?: string, items: CartItem[] = [item], extra: Record<string, unknown> = {}) {
  return new NextRequest("http://localhost/api/checkout", {
    method: "POST",
    body: JSON.stringify({ items, customerInfo, paymentMethod, ...extra }),
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
  });
}
function expectNoOrder() {
  expect(mocks.createOrder).not.toHaveBeenCalled();
  expect(mocks.createOrderItems).not.toHaveBeenCalled();
  expect(mocks.createMercadoPagoPreference).not.toHaveBeenCalled();
  expect(mocks.sendBankTransferInstructions).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.threshold = "5000";
  mocks.fallbackRate = null;
  mocks.zone = { ...mocks.zone, is_active: true, regional_rate: 500 };
  mocks.existingOrder = null; mocks.dbError = null; mocks.coupon = null; mocks.couponAvailable = true; mocks.reserveError = null;
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "coupon_available" ? mocks.couponAvailable : null, error: name === "reserve_order_coupon" ? mocks.reserveError : null }));
  mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  mocks.findManyByIds.mockResolvedValue([product]);
  mocks.createOrder.mockResolvedValue({ id: "o1" });
  mocks.createOrderItems.mockResolvedValue(undefined);
  mocks.createMercadoPagoPreference.mockResolvedValue({ preferenceId: "mp1", initPoint: "https://example.com/pay" });
  mocks.findByIdWithItems.mockResolvedValue({ id: "o1" });
  mocks.getConfigs.mockResolvedValue([
    { config_key: "bank_transfer_alias", config_value: "prueba.alias" },
    { config_key: "bank_transfer_bank", config_value: "Banco de prueba" },
    { config_key: "bank_transfer_holder", config_value: "Titular de prueba" },
    { config_key: "bank_transfer_cbu", config_value: JSON.stringify("1234567890123456789012") },
  ]);
});

describe("POST /api/checkout catalog validation", () => {

  describe.each(["mercadopago", "bank_transfer"])("regional shipping with %s", (method) => {
    it.each([
      { is_active: false, regional_rate: 500 },
      { is_active: true, regional_rate: null },
    ])("rejects an unavailable rate before creating an order", async (zone) => {
      mocks.zone = { ...mocks.zone, ...zone };
      mocks.threshold = "1000";

      const response = await POST(request(method));

      expect(response.status).toBe(409);
      expect((await response.json()).error).toContain("tarifa");
      expectNoOrder();
      const cartResponse = await quoteCart(new NextRequest("http://localhost/api/cart/quote", {
        method: "POST",
        body: JSON.stringify({ items: [item], postalCode: customerInfo.postalCode, paymentMethod: method }),
      }));
      expect(cartResponse.status).toBe(409);
      expect(await cartResponse.json()).toMatchObject({ shippingToCoordinate: true });
    });

    it.each([{ base: 500, shipping: 500 }, { base: null, shipping: 3800 }])(
      "uses the same total as the cart with a base or fallback rate", async ({ base, shipping }) => {
      mocks.zone = { ...mocks.zone, regional_rate: base };
      mocks.fallbackRate = 3800;
      const quoteResponse = await quoteCart(new NextRequest("http://localhost/api/cart/quote", {
        method: "POST",
        body: JSON.stringify({ items: [item], postalCode: customerInfo.postalCode, paymentMethod: method }),
      }));
      expect(quoteResponse.status).toBe(200);
      const { quote } = await quoteResponse.json();
      expect(quote).toMatchObject({ shipping, total: shipping + (method === "bank_transfer" ? 1800 : 2000) });

      const response = await POST(request(method, [item], { expectedTotal: quote.total }));

      expect(response.status).toBe(200);
      expect(mocks.createOrder.mock.calls[0][4]).toMatchObject({ shipping: quote.shipping, total: quote.total });
    });
  });

  it.each(["mercadopago", "bank_transfer"])("rejects tampered prices before writing for %s", async (method) => {
    const response = await POST(request(method, [{ ...item, price: 1 }]));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain("precio");
    expectNoOrder();
  });

  it.each(["mercadopago", "bank_transfer"])("rejects a missing product for %s", async (method) => {
    mocks.findManyByIds.mockResolvedValue([]);
    expect((await POST(request(method))).status).toBe(409);
    expectNoOrder();
  });

  it.each(["mercadopago", "bank_transfer"])("fails closed if the catalog cannot be read for %s", async (method) => {
    mocks.findManyByIds.mockRejectedValue(new Error("Catalog unavailable"));
    expect((await POST(request(method))).status).toBe(500);
    expectNoOrder();
  });

  it("preserves the default Mercado Pago response and passes catalog data to payment", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ method: "mercadopago", id: "mp1", init_point: "https://example.com/pay" });
    expect(mocks.createOrder).toHaveBeenCalledWith("u1", customerInfo, [canonicalItem], "mercadopago", { subtotal: 2000, discount: 0, shipping: 500, total: 2500 }, expect.objectContaining({ coupon_discount_amount: 0, transfer_discount_amount: 0, shipping_zone_key: "cordoba" }));
    expect(mocks.createOrderItems).toHaveBeenCalledWith("o1", [canonicalItem]);
    expect(mocks.createMercadoPagoPreference).toHaveBeenCalledWith({ id: "o1" }, [canonicalItem], customerInfo);
  });

  it("keeps transfer discounts based on catalog prices and stored percentages", async () => {
    const response = await POST(request("bank_transfer"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ method: "bank_transfer", redirectUrl: "/checkout/transferencia/o1" });
    expect(mocks.createOrder).toHaveBeenCalledWith("u1", customerInfo, [canonicalItem], "bank_transfer", {
      subtotal: 2000, discount: 200, shipping: 500, total: 2300,
    }, expect.objectContaining({ transfer_discount_amount: 200 }));
    expect(mocks.createOrderItems).toHaveBeenCalledWith("o1", [canonicalItem]);
    expect(mocks.createMercadoPagoPreference).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated checkout before reading the catalog", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST(request())).status).toBe(401);
    expect(mocks.findManyByIds).not.toHaveBeenCalled();
    expectNoOrder();
  });

  it.each(["mercadopago", "bank_transfer"])("rejects an invalid variant before writing for %s", async (method) => {
    expect((await POST(request(method, [{ ...item, variantId: "other-product-variant" }]))).status).toBe(409);
    expectNoOrder();
  });

  it.each(["mercadopago", "bank_transfer"])("uses variant pricing for %s", async (method) => {
    mocks.findManyByIds.mockResolvedValue([{
      ...product,
      product_variants: [{ id: "v1", price: 1500, sku: "V1", option1: "100ml", image_url: null }],
    }]);
    const response = await POST(request(method, [{ ...item, variantId: "v1", price: 1500 }]));
    expect(response.status).toBe(200);
    expect(mocks.createOrderItems).toHaveBeenCalledWith("o1", [{
      ...canonicalItem, variantId: "v1", price: 1500, sku: "V1", size: "100ml",
    }]);
    if (method === "bank_transfer") {
      expect(mocks.createOrder.mock.calls[0][4]).toEqual({ subtotal: 3000, discount: 300, shipping: 500, total: 3200 });
    }
  });
});

const activeCoupon = { id: "c1", code: "CAMPANA", type: "percent", value: 20, minimum_purchase: 0, expires_at: null, usage_limit: 1, is_active: true, archived: false, combinable_con_transferencia: true, updated_at: "2026-10-01T00:00:00Z" };
describe("Tirada 4 checkout", () => {
  it("cascada en backend y reserva antes de enviar instrucciones", async () => {
    mocks.coupon = activeCoupon;
    expect((await POST(request("bank_transfer", [item], { couponCode: "campana" }))).status).toBe(200);
    expect(mocks.createOrder.mock.calls[0][4]).toEqual({ subtotal: 2000, discount: 560, shipping: 500, total: 1940 });
    expect(mocks.rpc).toHaveBeenCalledWith("reserve_order_coupon", { p_order_id: "o1", p_coupon_id: "c1", p_updated_at: activeCoupon.updated_at });
    expect(mocks.createOrder.mock.calls[0][5]).toMatchObject({ coupon_discount_amount: 400, transfer_discount_amount: 160 });
  });
  it("flag no combinable desactiva solo el descuento de transferencia", async () => {
    mocks.coupon = { ...activeCoupon, combinable_con_transferencia: false };
    expect((await POST(request("bank_transfer", [item], { couponCode: "CAMPANA" }))).status).toBe(200);
    expect(mocks.createOrder.mock.calls[0][4]).toEqual({ subtotal: 2000, discount: 400, shipping: 500, total: 2100 });
  });
  it("rechaza cupón agotado antes de crear pedido", async () => {
    mocks.coupon = activeCoupon; mocks.couponAvailable = false;
    expect((await POST(request("mercadopago", [item], { couponCode: "CAMPANA" }))).status).toBe(409); expectNoOrder();
  });
  it("no crea preferencia ni manda correo cuando el último uso se perdió al reservar", async () => {
    mocks.coupon = activeCoupon; mocks.reserveError = { message: "agotado" };
    const response = await POST(request("mercadopago", [item], { couponCode: "CAMPANA" }));
    expect(response.status).toBe(409); expect((await response.json()).needsNewRequest).toBe(true);
    expect(mocks.createMercadoPagoPreference).not.toHaveBeenCalled(); expect(mocks.sendBankTransferInstructions).not.toHaveBeenCalled();
  });
  it("rechaza falta de CP y un total que cambió desde la cotización", async () => {
    expect((await POST(request("mercadopago", [item], { customerInfo: { ...customerInfo, postalCode: "" } }))).status).toBe(409);
    expect((await POST(request("mercadopago", [item], { expectedTotal: 1 }))).status).toBe(409); expectNoOrder();
  });
  it.each(["mercadopago", "bank_transfer"])("recupera el mismo pedido de %s en un reintento", async method => {
    const extra = { checkoutRequestId: "00000000-0000-0000-0000-000000000099" };
    expect((await POST(request(method, [item], extra))).status).toBe(200);
    const metadata = mocks.createOrder.mock.calls[0][5];
    mocks.existingOrder = { id: "o1", status: "pending", checkout_ready: true, checkout_fingerprint: metadata.checkout_fingerprint, payment_method: method === "bank_transfer" ? method : null, mercadopago_preference_id: "mp1" };
    expect((await POST(request(method, [item], extra))).status).toBe(200);
    expect(mocks.createOrder).toHaveBeenCalledTimes(1); expect(mocks.createOrderItems).toHaveBeenCalledTimes(1);
  });
  it("no reutiliza una clave de otro carrito", async () => {
    mocks.existingOrder = { id: "o1", checkout_fingerprint: "otro", checkout_ready: true };
    expect((await POST(request())).status).toBe(409); expectNoOrder();
  });
});

describe("Umbral de envío gratis desde el admin", () => {
  it("propaga la edición al aviso, al carrito y al checkout", async () => {
    const cart = [{ ...item, price: 80000, quantity: 1 }];
    mocks.findManyByIds.mockResolvedValue([{ ...product, price: 80000 }]);
    mocks.coupon = { id: "c1", code: "ENVIO", type: "fixed", value: 3000, minimum_purchase: 0, expires_at: null, is_active: true };
    const getQuote = async (couponCode?: string) => {
      const response = await quoteCart(new Request("http://localhost/api/cart/quote", {
        method: "POST",
        body: JSON.stringify({ items: cart, postalCode: "5000", couponCode }),
      }));
      expect(response.status).toBe(200);
      return (await response.json()).quote;
    };
    const setThreshold = async (config_value: number) => {
      const response = await updateConfig(new NextRequest("http://localhost/api/admin/system/config", {
        method: "PUT",
        body: JSON.stringify({ updates: [{ config_key: "free_shipping_threshold", config_value }] }),
      }));
      expect(response.status).toBe(200);
      expect((await response.json()).results).toMatchObject([{ success: true }]);
      expect(await (await getShippingPolicy()).json()).toEqual({ freeShippingThreshold: config_value });
    };

    await setThreshold(77000);
    expect(await getQuote()).toMatchObject({ netProducts: 80000, shipping: 0 });
    expect(await getQuote("ENVIO")).toMatchObject({ netProducts: 77000, shipping: 0, total: 77000 });
    await setThreshold(78000);
    expect(await getQuote("ENVIO")).toMatchObject({ netProducts: 77000, shipping: 500, total: 77500 });

    const checkout = await POST(request("mercadopago", cart, { couponCode: "ENVIO", expectedTotal: 77000 }));
    expect(checkout.status).toBe(409);
    expect((await checkout.json()).error).toContain("El total cambió");
    expectNoOrder();
  });
});
