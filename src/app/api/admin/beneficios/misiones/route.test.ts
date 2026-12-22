import { afterEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { GET, PATCH } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), from: vi.fn(), find: vi.fn(), upsert: vi.fn(),
}));
vi.mock("@/lib/auth/helpers", () => ({
  requireAdmin: mocks.auth,
  getServiceClient: () => ({ from: mocks.from }),
}));

const initial = { verified_email: 20, profile_photo: 80, purchase_review: 30, review_photo: 40, product_story: 60 };
const request = (value: unknown) => new Request("http://localhost/api/admin/beneficios/misiones", {
  method: "PATCH", body: JSON.stringify(value),
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

it("uses the environment only for unset values, including when another mission was paused", async () => {
  vi.stubEnv("DALUZ_LOYALTY_MISSION_EMAIL_POINTS", "20");
  vi.stubEnv("DALUZ_LOYALTY_MISSION_PHOTO_POINTS", "80");
  mocks.auth.mockResolvedValue({ ok: true, user: { id: "admin-1" } });
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: mocks.find }) }) });
  mocks.find.mockResolvedValue({ data: { config_value: { verified_email: 0 } }, error: null });
  const response = await GET();
  expect(response.status).toBe(200);
  expect((await response.json()).points).toMatchObject({ verified_email: 0, profile_photo: 80 });
});

it("saves all five values together and rejects incorrect values", async () => {
  mocks.auth.mockResolvedValue({ ok: true, user: { id: "admin-1" } });
  mocks.from.mockReturnValue({ upsert: mocks.upsert });
  mocks.upsert.mockResolvedValue({ error: null });
  expect((await PATCH(request({ ...initial, review_photo: 1501 }))).status).toBe(400);
  expect(mocks.upsert).not.toHaveBeenCalled();
  const points = { ...initial, review_photo: 0 };
  expect((await PATCH(request(points))).status).toBe(200);
  expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
    config_key: "loyalty_mission_points", config_value: points, is_public: false, last_modified_by: "admin-1",
  }), { onConflict: "config_key" });
});

it("rejects edits from a customer and reports a storage error instead of falling back", async () => {
  mocks.auth.mockResolvedValueOnce({ ok: false, response: new NextResponse(null, { status: 403 }) });
  expect((await PATCH(request(initial))).status).toBe(403);
  expect(mocks.from).not.toHaveBeenCalled();

  mocks.auth.mockResolvedValue({ ok: true, user: { id: "admin-1" } });
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: mocks.find }) }) });
  mocks.find.mockResolvedValue({ data: null, error: { message: "unavailable" } });
  expect((await GET()).status).toBe(503);
});
