import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  drain: vi.fn(),
  reviews: vi.fn(),
}));
vi.mock("@/lib/auth/helpers", () => ({ getServiceClient: mocks.client }));
vi.mock("@/lib/repositories/orders.repository", () => ({
  OrdersRepository: class {},
}));
vi.mock("@/lib/repositories/payment-effects.repository", () => ({
  PaymentEffectsRepository: class {
    reviewCount = mocks.reviews;
  },
}));
vi.mock("@/lib/services/payment-effects.service", () => ({
  PaymentEffectsService: class {
    drain = mocks.drain;
  },
}));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CRON_SECRET", "local-test-secret");
  mocks.drain.mockResolvedValue({ succeeded: 1, failed: 0 });
  mocks.reviews.mockResolvedValue(0);
});
afterEach(() => vi.unstubAllEnvs());
function req(key = "local-test-secret") {
  return new NextRequest("http://localhost/api/cron/payment-effects", {
    headers: { authorization: `Bearer ${key}` },
  });
}
describe("payment recovery cron", () => {
  it("rejects a missing or wrong secret before accessing the database", async () => {
    expect((await GET(req("wrong"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(req(""))).status).toBe(401);
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("runs the worker only after authentication", async () => {
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      succeeded: 1,
      failed: 0,
      manualReview: 0,
    });
  });
  it("exposes manual review instead of reporting healthy recovery", async () => {
    mocks.reviews.mockResolvedValue(1);
    expect((await GET(req())).status).toBe(503);
  });
  it("exposes retry failures", async () => {
    mocks.drain.mockResolvedValue({ succeeded: 0, failed: 1 });
    expect((await GET(req())).status).toBe(503);
  });
});
