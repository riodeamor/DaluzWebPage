"use client";

import CommerceControls from "@/components/commerce/CommerceControls";
import { useCommerceQuote } from "@/hooks/useCommerceQuote";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { useCart } from "@/contexts/CartContext";
import { useAuthContext } from "@/contexts/AuthContext";
import {
  CreditCard,
  Truck,
  MapPin,
  User,
  Mail,
  Phone,
  ShoppingBag,
  ArrowLeft,
  Shield,
  Info,
  Landmark,
} from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { initMercadoPago, Wallet } from "@mercadopago/sdk-react";
import { createClient } from "@/utils/supabase/client";

interface CheckoutForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  addressNumber: string; // Added for street number
  city: string;
  state: string;
  zipCode: string;
  notes: string;
}

const EMPTY_CART: ReturnType<typeof useCart>["items"] = [];

export default function CheckoutPage() {
  const router = useRouter();
  const cart = useCart();
  const { clearCart, postalCode, setPostalCode, deliveryServiceId, setDeliveryServiceId } = cart;
  const [standaloneRewardIds, setStandaloneRewardIds] = useState<string[]>();
  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).getAll("canje");
    setStandaloneRewardIds(selected.length ? selected : undefined);
  }, []);
  const standalone = Boolean(standaloneRewardIds?.length);
  const { items, total, couponCode, orderGiftId, pointRewardId } = standalone
    ? { items: EMPTY_CART, total: 0, couponCode: "", orderGiftId: "", pointRewardId: "" }
    : cart;
  const { user } = useAuthContext();

  const [loading, setLoading] = useState(false);
  const [preferenceId, setPreferenceId] = useState<string | null>(null);
  const [selectedPaymentMethod, setPaymentMethod] = useState<
    "mercadopago" | "bank_transfer"
  >("mercadopago");
  const paymentMethod = standalone ? "bank_transfer" : selectedPaymentMethod;
  const [transferAvailable, setTransferAvailable] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const [form, setForm] = useState<CheckoutForm>({
    firstName: "",
    lastName: "",
    email: user?.email || "",
    phone: "",
    address: "",
    addressNumber: "", // Added for street number
    city: "",
    state: "",
    zipCode: postalCode,
    notes: "",
  });

  const [selectedLoyaltyPoints, setSelectedLoyaltyPoints] = useState(0);
  const loyaltyPoints = !standalone && paymentMethod === "bank_transfer" && !couponCode ? selectedLoyaltyPoints : 0;
  const { quote, error: quoteError, pending: quotePending, shippingToCoordinate } = useCommerceQuote(items, form.zipCode, couponCode, paymentMethod, deliveryServiceId, loyaltyPoints, orderGiftId, pointRewardId, standaloneRewardIds);
  const selectedDelivery = quote?.deliveryOptions?.find(option => option.serviceId === deliveryServiceId);
  const requestRef = useRef<{ signature: string; id: string } | null>(null);

  // Cambiar de metodo invalida la preferencia de MercadoPago ya creada.
  //
  // Sin esto pasan tres cosas: el boton de enviar queda deshabilitado para
  // siempre (su disabled incluye !!preferenceId y nada lo limpiaba), el brick
  // de Wallet sigue montado aunque elijas transferencia, y al re-renderizar el
  // SDK de MercadoPago agrega un segundo boton en vez de reemplazar el primero.
  useEffect(() => {
    setPreferenceId(null);
  }, [paymentMethod, items, form.zipCode, couponCode, loyaltyPoints, orderGiftId, pointRewardId, standaloneRewardIds]);

  // Si faltan los datos bancarios, la opcion transferencia no se ofrece:
  // es preferible a mandar al cliente a transferir a ninguna parte.
  useEffect(() => {
    fetch("/api/public/config?keys=bank_transfer_cbu,bank_transfer_alias")
      .then((r) => r.json())
      .then((res) => {
        const configs = res?.configs ?? {};
        const benefitsRehearsal = res?.benefitsRehearsal === true;
        if (benefitsRehearsal) setPaymentMethod("bank_transfer");
        setTransferAvailable(
          benefitsRehearsal || Boolean(configs.bank_transfer_cbu && configs.bank_transfer_alias),
        );
      })
      .catch(() => setTransferAvailable(false));
  }, []);

  // Initialize Mercado Pago with dynamic public key
  useEffect(() => {
    const initializeMercadoPago = async () => {
      try {
        // Try to get public key from API (uses correct key based on test_mode)
        const response = await fetch("/api/mercadopago/public-key");
        const data = await response.json();

        if (data.publicKey) {
          initMercadoPago(data.publicKey);
        } else {
          // Fallback to environment variable
          initMercadoPago(process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY!);
        }
      } catch (error) {
        console.warn(
          "Failed to fetch dynamic public key, using env fallback:",
          error,
        );
        // Fallback to environment variable
        initMercadoPago(process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY!);
      }
    };

    initializeMercadoPago();
  }, []);

  // Redirect if cart is empty
  if (items.length === 0 && !standalone && !loading) {
    return (
      <div className="checkout-page min-h-screen">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-2xl mx-auto text-center">
            <ShoppingBag className="h-16 w-16 text-white/60 mx-auto mb-4" />
            <h1 className="text-2xl font-title font-bold mb-2">
              Tu carrito está vacío
            </h1>
            <p className="mb-6">
              Agrega algunos productos a tu carrito antes de proceder al
              checkout.
            </p>
            <Link href="/productos">
              <Button
                className="commerce-primary font-semibold transition-all"
                style={{ borderRadius: "0px 15px" }}
              >
                Ir a productos
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }


  const handleInputChange = (field: keyof CheckoutForm, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (field === "zipCode") {
      setPostalCode(value);
      setDeliveryServiceId("");
    }
  };

  const validateForm = () => {
    const required = [
      "firstName",
      "lastName",
      "email",
      "phone",
      "address",
      "addressNumber",
      "city",
      "state",
      "zipCode",
    ];
    for (const field of required) {
      if (!form[field as keyof CheckoutForm]) {
        toast.error(`El campo ${field} es requerido`);
        return false;
      }
    }
    // Validar que se acepten los términos y condiciones
    if (!acceptTerms) {
      setTermsError(true);
      toast.error(
        "Debes aceptar los Términos y Condiciones y la Política de Privacidad para continuar",
      );
      return false;
    }
    setTermsError(false);
    return true;
  };

  const handleAcceptTerms = (checked: boolean) => {
    setAcceptTerms(checked);
    if (checked) setTermsError(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm() || (standalone && !transferAvailable)) return;
    if (quotePending || quoteError || !quote || quote.total === null) { toast.error(quoteError || "Esperá el cálculo de envío antes de continuar."); return; }
    if (!user) {
      toast.error("Debes iniciar sesión para continuar");
      router.push("/login");
      return;
    }

    setLoading(true);

    try {
      // Get the current session token for authentication
      const supabase = createClient();

      const {
        data: { session },
      } = await supabase.auth.getSession();

      const headers: HeadersInit = {
        "Content-Type": "application/json",
      };

      // Add authorization header if session exists
      if (session?.access_token) {
        headers["Authorization"] = `Bearer ${session.access_token}`;
        console.log("Checkout: Adding auth token to request");
      } else {
        console.warn(
          "Checkout: No session token available, trying without auth",
        );
      }

      const signature = JSON.stringify({ items, form, paymentMethod, couponCode, loyaltyPoints, orderGiftId, pointRewardId, standaloneRewardIds, expectedTotal: quote.total, deliveryQuoteToken: selectedDelivery?.quoteToken });
      if (requestRef.current?.signature !== signature) requestRef.current = { signature, id: crypto.randomUUID() };
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers,
        body: JSON.stringify({
          items: items,
          customerInfo: { ...form, postalCode: form.zipCode },
          paymentMethod, couponCode, standaloneRewardIds, pointRewardId: pointRewardId || undefined, orderGiftId: orderGiftId || undefined, loyaltyPoints: loyaltyPoints || undefined, checkoutRequestId: requestRef.current.id, expectedTotal: quote.total,
          deliveryServiceId: selectedDelivery?.serviceId, deliveryQuoteToken: selectedDelivery?.quoteToken,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        window.dispatchEvent(new Event("daluz-quote-refresh"));
        if (data.needsNewRequest) requestRef.current = null;
        // Log detailed error information
        console.error("Checkout API error response:", {
          status: response.status,
          statusText: response.statusText,
          data: data,
        });

        // Create a more detailed error message
        const errorMessage =
          data.details || data.error || "Failed to create payment preference";
        const fullError = data.mercadopagoResponse
          ? `${errorMessage}: ${JSON.stringify(data.mercadopagoResponse)}`
          : errorMessage;

        throw new Error(fullError);
      }

      if (data.method === "delivery_rehearsal") {
        toast.success("Pedido de ensayo guardado sin cobro.");
        clearCart();
        router.push("/productos");
        return;
      }

      if (data.method === "bank_transfer" && data.redirectUrl) {
        // El carrito se vacia en la pantalla de instrucciones, no aca: si
        // fallara la navegacion, el cliente no debe quedarse sin carrito.
        router.push(data.redirectUrl);
        return;
      }

      if (data.id) {
        setPreferenceId(data.id);
        // The Wallet component will now be rendered and will handle the redirect
      } else {
        toast.error("Could not start payment process.");
      }
    } catch (error) {
      console.error("Checkout error:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Error al procesar el pedido";
      toast.error(
        errorMessage.length > 100
          ? "Error al procesar el pedido. Por favor, verifica los datos e intenta nuevamente."
          : errorMessage,
      );
      setLoading(false);
    }
  };

  return (
    <div className="checkout-page min-h-screen">
      <div className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <Link
            href="/productos"
            className="inline-flex items-center mb-4 transition-colors"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Volver a productos
          </Link>
          <h1
            className="text-3xl font-title font-bold"
          >
            {standalone ? "Confirmar pedido de canjes" : "Finalizar compra"}
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Checkout Form */}
          <div className="lg:col-span-2 space-y-6">
            {/* Customer Information */}
            <Card
              className="commerce-panel checkout-panel"
            >
              <CardHeader>
                <CardTitle
                  className="flex items-center checkout-ui"
                >
                  <User className="h-5 w-5 mr-2" />
                  Información personal
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Nombre *
                    </label>
                    <Input
                      value={form.firstName}
                      onChange={(e) =>
                        handleInputChange("firstName", e.target.value)
                      }
                      placeholder="Tu nombre"
                      className="checkout-field"
                    />
                  </div>
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Apellido *
                    </label>
                    <Input
                      value={form.lastName}
                      onChange={(e) =>
                        handleInputChange("lastName", e.target.value)
                      }
                      placeholder="Tu apellido"
                      className="checkout-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Email *
                    </label>
                    <Input
                      type="email"
                      value={form.email}
                      onChange={(e) =>
                        handleInputChange("email", e.target.value)
                      }
                      placeholder="tu@email.com"
                      className="checkout-field"
                    />
                  </div>
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Teléfono *
                    </label>
                    <Input
                      value={form.phone}
                      onChange={(e) =>
                        handleInputChange("phone", e.target.value)
                      }
                      placeholder="+54 9 11 1234-5678"
                      className="checkout-field"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Shipping Information */}
            <Card
              className="commerce-panel checkout-panel"
            >
              <CardHeader>
                <CardTitle
                  className="flex items-center checkout-ui"
                >
                  <MapPin
                    className="h-5 w-5 mr-2"
                  />
                  Dirección de envío
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Calle *
                    </label>
                    <Input
                      value={form.address}
                      onChange={(e) =>
                        handleInputChange("address", e.target.value)
                      }
                      placeholder="E.g., Av. Corrientes"
                      className="checkout-field"
                    />
                  </div>
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Número *
                    </label>
                    <Input
                      value={form.addressNumber}
                      onChange={(e) =>
                        handleInputChange("addressNumber", e.target.value)
                      }
                      placeholder="E.g., 1234"
                      className="checkout-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Ciudad *
                    </label>
                    <Input
                      value={form.city}
                      onChange={(e) =>
                        handleInputChange("city", e.target.value)
                      }
                      placeholder="Ciudad"
                      className="checkout-field"
                    />
                  </div>
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Provincia *
                    </label>
                    <Input
                      value={form.state}
                      onChange={(e) =>
                        handleInputChange("state", e.target.value)
                      }
                      placeholder="Provincia"
                      className="checkout-field"
                    />
                  </div>
                  <div>
                    <label
                      className="text-sm font-medium mb-1 block"
                    >
                      Código Postal *
                    </label>
                    <Input
                      value={form.zipCode}
                      onChange={(e) =>
                        handleInputChange("zipCode", e.target.value)
                      }
                      placeholder="CP"
                      className="checkout-field"
                    />
                  </div>
                </div>

                <div>
                  <label
                    className="text-sm font-medium mb-1 block"
                  >
                    Notas adicionales
                  </label>
                  <Input
                    value={form.notes}
                    onChange={(e) => handleInputChange("notes", e.target.value)}
                    placeholder="Instrucciones especiales de entrega (opcional)"
                    className="checkout-field"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Payment Method */}
            <Card
              className="commerce-panel checkout-panel"
            >
              <CardHeader>
                <CardTitle
                  className="flex items-center checkout-ui"
                >
                  <CreditCard
                    className="h-5 w-5 mr-2"
                  />
                  Método de pago
                </CardTitle>
              </CardHeader>
              <CardContent>
                {standalone && !transferAvailable && <p>La transferencia todavía no está disponible.</p>}
                {!standalone && transferAvailable && (
                  <p className="text-sm mb-3">
                    Elegí cómo querés pagar:
                  </p>
                )}

                {/* Radios reales, ocultos visualmente: el label los activa al
                    hacer click y ademas quedan accesibles por teclado y lector
                    de pantalla sin escribir manejo de foco a mano. */}
                {!standalone && <label
                  className="flex items-start gap-3 p-4 checkout-payment border cursor-pointer transition-all"
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="mercadopago"
                    checked={paymentMethod === "mercadopago"}
                    onChange={() => setPaymentMethod("mercadopago")}
                    className="sr-only"
                  />
                  <span
                    className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2"
                    style={{ borderColor: "currentColor" }}
                    aria-hidden="true"
                  >
                    {paymentMethod === "mercadopago" && (
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: "currentColor" }}
                      />
                    )}
                  </span>
                  <span className="flex-1">
                    <span className="flex items-center gap-2">
                      <Shield className="h-5 w-5" />
                      <span
                        className="font-semibold"
                      >
                        Mercado Pago
                      </span>
                    </span>
                    <span
                      className="block text-sm mt-1"
                    >
                      Tarjeta de crédito, débito o efectivo. Pagás ahora y el
                      pedido queda confirmado al instante.
                    </span>
                  </span>
                </label>}

                {transferAvailable && (
                  <label
                    className="flex items-start gap-3 p-4 checkout-payment border cursor-pointer transition-all mt-3"
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="bank_transfer"
                      checked={paymentMethod === "bank_transfer"}
                      onChange={() => setPaymentMethod("bank_transfer")}
                      className="sr-only"
                    />
                    <span
                      className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2"
                      style={{ borderColor: "currentColor" }}
                      aria-hidden="true"
                    >
                      {paymentMethod === "bank_transfer" && (
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: "currentColor" }}
                        />
                      )}
                    </span>
                    <span className="flex-1">
                      <span className="flex items-center gap-2 flex-wrap">
                        <Landmark
                          className="h-5 w-5"
                        />
                        <span
                          className="font-semibold"
                        >
                          Transferencia bancaria
                        </span>
                        {!standalone && <span
                          className="text-xs px-2 py-0.5 font-semibold"
                          style={{
                            backgroundColor: "#AE0000",
                            color: "#FFF2E9",
                            borderRadius: "0 8px",
                          }}
                        >
                          CON DESCUENTO
                        </span>}
                      </span>
                      <span
                        className="block text-sm mt-1"
                      >
                        Te damos el CBU y tenés 72 horas para transferir. El
                        pedido se confirma cuando recibimos el pago.
                      </span>
                    </span>
                  </label>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Order Summary */}
          <div className="space-y-6">
            <Card
              className="commerce-panel checkout-panel"
            >
              <CardHeader>
                <CardTitle className="checkout-ui">
                  Resumen del pedido
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Items */}
                <div className="space-y-3">
                  {items.map((item) => (
                    <div key={item.id} className="flex gap-3">
                      <div className="relative h-16 w-16 flex-shrink-0">
                        <Image
                          src={item.image || "/images/placeholder-product.jpg"}
                          alt={item.name}
                          fill
                          className="object-cover rounded-md"
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <h4
                          className="font-medium text-sm line-clamp-2"
                        >
                          {item.name}
                        </h4>
                        {item.size && (
                          <p
                            className="text-xs"
                          >
                            {item.size}
                          </p>
                        )}
                        <div className="flex justify-between items-center">
                          <span
                            className="text-sm"
                          >
                            Cantidad: {item.quantity}
                          </span>
                          <span
                            className="font-semibold text-sm"
                          >
                            $
                            {(item.price * item.quantity).toLocaleString(
                              "es-AR",
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <Separator className="bg-white/25" />

                {(() => {
                  const blocking = items.filter(
                    (i) => !i.installments3Enabled,
                  );
                  const eligible = items.filter(
                    (i) => i.installments3Enabled,
                  );
                  if (blocking.length === 0 || eligible.length === 0)
                    return null;
                  const blockingNames = blocking
                    .map((i) => i.name)
                    .join(", ");
                  return (
                    <div
                      className="flex gap-2 p-3 rounded-lg text-xs leading-relaxed"
                      style={{
                        backgroundColor: "#FEF3C7",
                        border: "1px solid #FCD34D",
                        color: "#92400E",
                      }}
                    >
                      <Info className="h-4 w-4 flex-shrink-0 mt-0.5" />
                      <div>
                        <strong>{blockingNames}</strong>{" "}
                        {blocking.length === 1 ? "no tiene" : "no tienen"} 3
                        cuotas sin interés habilitadas. Si{" "}
                        {blocking.length === 1
                          ? "lo retirás"
                          : "los retirás"}{" "}
                        del carrito, podés pagar el resto en 3 cuotas sin
                        interés.
                      </div>
                    </div>
                  );
                })()}

                {quote?.standaloneRewards && <div className="space-y-2">
                  <ul>{quote.standaloneRewards.rewards.map((reward, index) => <li key={index}>
                    {reward.product}{reward.variety ? ` · ${reward.variety}` : ""} · {reward.points.toLocaleString("es-AR")} puntos
                  </li>)}</ul>
                  <p>Preparación del pedido · {quote.standaloneRewards.preparationPoints} puntos</p>
                  <strong>Total · {quote.standaloneRewards.points.toLocaleString("es-AR")} puntos + envío</strong>
                </div>}
                <CommerceControls quote={quote} error={quoteError} pending={quotePending} shippingToCoordinate={shippingToCoordinate} standalone={standalone} />
                {quote?.loyalty && quote.loyalty.maximum > 0 && (
                  <label className="block space-y-2">
                    <span className="block">Usá tus puntos por transferencia</span>
                    <select className="checkout-field w-full min-w-0 rounded border p-2" value={loyaltyPoints}
                      onChange={event => setSelectedLoyaltyPoints(Number(event.target.value))}>
                      <option className="text-black" value={0}>Guardar mis puntos</option>
                      {Array.from({ length: quote.loyalty.maximum / 100 }, (_, index) => (index + 1) * 100).map(points => (
                        <option className="text-black" key={points} value={points}>
                          {points} puntos · Ahorrá ${(points * 10).toLocaleString("es-AR")}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!quote?.loyalty && loyaltyPoints > 0 && !quotePending && (
                  <button type="button" className="underline" onClick={() => setSelectedLoyaltyPoints(0)}>Quitar descuento por puntos</button>
                )}

                {/* Totals */}
                <div className="space-y-2">
                  <div
                    className="flex justify-between text-sm font-title"
                  >
                    <span>Subtotal:</span>
                    <span>${total.toLocaleString("es-AR")}</span>
                  </div>
                  <Separator className="bg-white/25" />
                  <div
                    className="flex justify-between font-semibold text-lg font-title"
                  >
                    <span>Total:</span>
                    <span>{quote?.total != null ? "$" + quote.total.toLocaleString("es-AR") : "Por calcular"}</span>
                  </div>
                  <p
                    className="text-xs pt-1"
                  >
                    El total final incluye envío y descuentos aplicados.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Shipping Info */}
            <Card
              className="commerce-panel checkout-panel"
            >
              <CardContent className="pt-6">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4" style={{ color: "#10B981" }} />
                    <span className="text-sm">
                      Envío en 3-5 días hábiles
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4" />
                    <span className="text-sm">
                      Compra protegida
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Terms and Conditions Checkbox - REQUIRED BY LAW */}
            <div
              className={`commerce-panel p-4 ${termsError ? "checkout-terms-error" : ""}`}
            >
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => handleAcceptTerms(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-brand-primary"
                  style={{ accentColor: "#AE0000" }}
                />
                <span className="text-sm">
                  He leído y acepto los{" "}
                  <Link
                    href="/politicas/terminos"
                    target="_blank"
                    className="underline font-semibold hover:opacity-80"
                  >
                    Términos y Condiciones
                  </Link>{" "}
                  y la{" "}
                  <Link
                    href="/politicas/privacidad"
                    target="_blank"
                    className="underline font-semibold hover:opacity-80"
                  >
                    Política de Privacidad
                  </Link>
                  . *
                </span>
              </label>
              {termsError && (
                <p className="text-xs text-rose-100 mt-2 ml-8">
                  Debes aceptar los términos y condiciones para continuar
                </p>
              )}
            </div>

            {/* Submit Button */}
            <Button
              onClick={handleSubmit}
              disabled={loading || !!preferenceId || (standalone && !transferAvailable)}
              className="commerce-primary w-full font-semibold h-12 transition-all hover:opacity-90"
            >
              {loading ? (
                "Procesando..."
              ) : (
                <>
                  <CreditCard className="h-4 w-4 mr-2" />
                  Continuar con el pago
                </>
              )}
            </Button>

            {/* This component will handle the redirect to Mercado Pago.
                La guarda por metodo es defensa en profundidad: el efecto de
                arriba ya limpia preferenceId al cambiar de metodo, pero esto
                garantiza que el brick nunca aparezca en el flujo de
                transferencia aunque quede un id colgado. */}
            {preferenceId && paymentMethod === "mercadopago" && (
              <div className="mt-4">
                <Wallet initialization={{ preferenceId }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
