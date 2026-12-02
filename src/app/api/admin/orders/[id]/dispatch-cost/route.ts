import { NextResponse } from "next/server";
import { z } from "zod";
import { getServiceClient, requireAdmin } from "@/lib/auth/helpers";

const cents = z.number().int().nonnegative().max(99999999999);
const changeSchema = z.object({ costCents: cents, expectedCostCents: cents.nullable() }).strict();
const selectCost = "cost_cents";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const db = getServiceClient();
  const [order, actual] = await Promise.all([
    db.from("orders").select("shipping_amount,delivery_quote").eq("id", params.id).maybeSingle(),
    db.from("order_dispatch_costs").select(selectCost).eq("order_id", params.id).maybeSingle(),
  ]);
  if (order.error || actual.error) return NextResponse.json({ error: "No pudimos cargar el costo de despacho." }, { status: 503 });
  if (!order.data) return NextResponse.json({ error: "Pedido no encontrado." }, { status: 404 });

  return NextResponse.json({
    customerShippingArs: order.data.shipping_amount,
    carrierQuoteArs: order.data.delivery_quote?.carrierCostArs ?? null,
    costCents: actual.data?.cost_cents ?? null,
  }, { headers });
}

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ingresá un costo válido en pesos." }, { status: 400 });

  const { costCents, expectedCostCents } = parsed.data;
  const table = getServiceClient().from("order_dispatch_costs");
  const values = { cost_cents: costCents, updated_by: auth.user.id, updated_at: new Date().toISOString() };
  const query = expectedCostCents === null
    ? table.insert({ ...values, order_id: params.id })
    : table.update(values).eq("order_id", params.id).eq("cost_cents", expectedCostCents);
  const { data, error } = await query.select(selectCost).maybeSingle();

  if (error?.code === "23503") return NextResponse.json({ error: "Pedido no encontrado." }, { status: 404 });
  if (error?.code === "23505") {
    return NextResponse.json({ error: "El costo cambió. Volvé a abrir el pedido antes de guardar." }, { status: 409 });
  }
  if (error) return NextResponse.json({ error: "No pudimos guardar el costo de despacho." }, { status: 503 });
  if (!data) return NextResponse.json({ error: "El costo cambió. Volvé a abrir el pedido antes de guardar." }, { status: 409 });
  return NextResponse.json({ costCents: data.cost_cents }, { headers });
}
