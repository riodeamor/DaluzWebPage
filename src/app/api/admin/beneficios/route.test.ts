import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ admin: true, service: vi.fn(), from: vi.fn(), insert: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/auth/helpers", () => ({
  requireAdmin: async () => mock.admin ? { ok: true } : { ok: false, response: new Response(null, { status: 403 }) },
  getServiceClient: mock.service,
}));

import { GET, PATCH, POST } from "./route";
import { rewardShipment } from "@/lib/commerce/order-gifts";

const id = "00000000-0000-0000-0000-000000000001";
const gift = { kind: "gift", level: 45000, product_name: "Muestra", variety: null,
  units: 8, weight_g: 50, length_cm: 5, width_cm: 5, height_cm: 3 };
const reward = { ...gift, kind: "reward", level: 1100 };
const request = (data: object) => new Request("https://example.test/api/admin/beneficios", {
  method: "POST", body: JSON.stringify(data),
});

beforeEach(() => {
  vi.clearAllMocks();
  mock.admin = true;
  mock.service.mockReturnValue({ from: mock.from });
  mock.from.mockImplementation((table: string) => {
    const result = table === "orders" ? { count: 3 } : { data: [{ id, threshold: 45000, units: 8 }] };
    const query = {
      select: () => query, order: () => query, eq: () => query, is: () => query, or: () => query,
      then: (resolve: (value: unknown) => unknown) => resolve(result),
      maybeSingle: async () => ({ data: { id }, error: null }),
      insert: (value: unknown) => { mock.insert(value); return query; },
      update: (value: unknown) => { mock.update(value); return query; },
    };
    return query;
  });
});

it("checks admin access before using the service role for every action", async () => {
  mock.admin = false;
  expect((await GET(new Request("https://example.test/api/admin/beneficios"))).status).toBe(403);
  expect((await POST(request(gift))).status).toBe(403);
  expect((await PATCH(request({ id, is_active: true }))).status).toBe(403);
  expect(mock.service).not.toHaveBeenCalled();
});

it.each([gift, reward])("creates a draft even if activation was requested", async fields => {
  expect((await POST(request({ ...fields, is_active: true }))).status).toBe(201);
  expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({
    is_active: false, threshold: fields.kind === "gift" ? 45000 : null,
    points_cost: fields.kind === "reward" ? 1100 : null,
  }));
});

it.each([{ level: 65 }, { units: -1 }, { width_cm: 0 }, { weight_g: 0 }])("rejects invalid option details", async invalid => {
  expect((await POST(request({ ...gift, ...invalid }))).status).toBe(400);
  expect(mock.insert).not.toHaveBeenCalled();
});

it("counts reserved units and edits or toggles an option without deleting it", async () => {
  const response = await GET(new Request("https://example.test/api/admin/beneficios"));
  expect(await response.json()).toEqual({ items: [{ id, threshold: 45000, units: 8, available: 5 }] });
  expect((await PATCH(request({ id, ...gift, units: 10 }))).status).toBe(200);
  expect(mock.update).toHaveBeenLastCalledWith(expect.objectContaining({ units: 10 }));
  for (const is_active of [false, true]) {
    expect((await PATCH(request({ id, is_active }))).status).toBe(200);
    expect(mock.update).toHaveBeenLastCalledWith({ is_active });
  }
});

it("rejects image links outside the store before persisting them", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co");
  try {
    expect((await POST(request({ ...gift, image_url: "https://example.test/photo.webp" }))).status).toBe(400);
    expect(mock.insert).not.toHaveBeenCalled();
    const image_url = `https://fixture.supabase.co/storage/v1/object/public/product-images/benefits/${id}.webp`;
    expect((await POST(request({ ...gift, image_url }))).status).toBe(201);
    expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({ image_url }));
    expect((await PATCH(request({ id, ...gift, image_url: null }))).status).toBe(200);
    expect(mock.update).toHaveBeenCalledWith(expect.objectContaining({ image_url: null }));
  } finally {
    vi.unstubAllEnvs();
  }
});

it("rejects files labeled WebP whose content is not WebP", async () => {
  const form = new FormData();
  form.append("file", new Blob(["not an image"], { type: "image/webp" }), "foto.webp");
  const response = await POST(new Request("https://example.test/api/admin/beneficios", { method: "POST", body: form }));
  expect(response.status).toBe(400);
  expect(mock.service).not.toHaveBeenCalled();
});

it("saves a linked draft with zero units before measurements are entered", async () => {
  const catalogProduct = { id, name: "Agni", dimensions: null };
  mock.from.mockImplementation(table => table === "products"
    ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: catalogProduct }) }) }) }
    : { insert: async (fields: unknown) => { mock.insert(fields); return {}; } });

  expect((await POST(request({ kind: "gift", level: 88000, catalog_product_id: id, units: 0 }))).status).toBe(201);
  expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({
    catalog_product_id: id, product_name: "Agni", is_active: false, threshold: 88000,
    units: 0, weight_g: null, length_cm: null, width_cm: null, height_cm: null,
  }));
});

it("blocks activation without catalog measurements and reads updated measurements for shipping", async () => {
  const product = { dimensions: null as object | null };
  const entry = { id, catalog_product_id: id, product_name: "Serena", variety: null,
    weight_g: null, length_cm: null, width_cm: null, height_cm: null };
  mock.from.mockImplementation(table => {
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: table === "products" ? product : entry }),
      update: (fields: unknown) => { mock.update(fields); return query; },
    };
    return query;
  });

  expect((await PATCH(request({ id, is_active: true }))).status).toBe(400);
  expect(mock.update).not.toHaveBeenCalled();

  product.dimensions = { length_cm: 10, width_cm: 4, height_cm: 5, shipping_weights: { total_g: 90 } };
  expect((await PATCH(request({ id, is_active: true }))).status).toBe(200);
  expect((await rewardShipment(mock.service(), entry)).parcelProduct?.dimensions).toEqual(product.dimensions);

  product.dimensions = { ...product.dimensions, shipping_weights: { total_g: 105 } };
  expect((await rewardShipment(mock.service(), entry)).parcelProduct?.dimensions)
    .toMatchObject({ shipping_weights: { total_g: 105 } });
});
