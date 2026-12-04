import { z } from "zod";
import type { ShippingParcel } from "./shipping-parcels";

const ratesResponse = z.object({ rates: z.array(z.object({
  deliveredType: z.string(), productType: z.string(), price: z.number().finite().nonnegative(),
})) });
const agenciesResponse = z.array(z.object({
  code: z.string(), name: z.string(), status: z.string(),
  services: z.object({ pickupAvailability: z.boolean() }),
  location: z.object({ address: z.object({ streetName: z.string(), streetNumber: z.string(),
    locality: z.string(), postalCode: z.string() }) }),
}));

let tokenCache: { key: string; token: Promise<string>; until: number } | undefined;

export function miCorreoClient() {
  const { MICORREO_API_USER: user, MICORREO_API_PASSWORD: password, MICORREO_CUSTOMER_ID: customerId } = process.env;
  if (!user || !password || !customerId) return null;
  const host = process.env.MICORREO_API_ENV === "test" ? "apitest" : "api";
  const base = `https://${host}.correoargentino.com.ar/micorreo/v1`;
  const key = `${base}:${user}`;

  async function request(path: string, init: RequestInit) {
    const signal = AbortSignal.timeout(3500);
    if (tokenCache?.key !== key || tokenCache.until <= Date.now()) {
      const token = fetch(`${base}/token`, { method: "POST", cache: "no-store", redirect: "error", signal,
        headers: { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
      }).then(async response => {
        if (!response.ok) throw new Error(`MiCorreo token HTTP ${response.status}`);
        return z.object({ token: z.string().min(1) }).parse(await response.json()).token;
      });
      tokenCache = { key, token, until: Date.now() + 60_000 };
    }
    const cached = tokenCache;
    try {
      const response = await fetch(`${base}${path}`, { ...init, cache: "no-store", redirect: "error", signal,
        headers: { Authorization: `Bearer ${await cached.token}`, "Content-Type": "application/json" },
      });
      if (!response.ok) {
        if (response.status === 401 && tokenCache === cached) tokenCache = undefined;
        throw new Error(`MiCorreo HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      if (tokenCache === cached) void cached.token.catch(() => { if (tokenCache === cached) tokenCache = undefined; });
      throw error;
    }
  }

  return {
    async rates(origin: string, destination: string, parcel: ShippingParcel) {
      if (parcel.weightG > 25_000 || parcel.dimensions.some(side => side > 150)) return [];
      const [length, width, height] = parcel.dimensions.map(Math.ceil);
      const result = await request("/rates", { method: "POST", body: JSON.stringify({ customerId,
        postalCodeOrigin: origin, postalCodeDestination: destination,
        dimensions: { weight: parcel.weightG, length, width, height },
      }) });
      return ratesResponse.parse(result).rates.filter(rate => rate.productType === "CP");
    },
    async branches(postal: string, provinceCode: string) {
      const query = new URLSearchParams({ customerId, provinceCode, services: "pickup_availability" });
      const agencies = agenciesResponse.parse(await request(`/agencies?${query}`, { method: "GET" }));
      return agencies.flatMap(agency => {
        const address = agency.location.address;
        if (agency.status !== "ACTIVE" || !agency.services.pickupAvailability ||
            address.postalCode.match(/\d{4}/)?.[0] !== postal) return [];
        return [{ id: agency.code, name: agency.name,
          address: `${address.streetName} ${address.streetNumber} · ${address.locality}`, postalCode: address.postalCode }];
      }).sort((a, b) => a.id.localeCompare(b.id));
    },
  };
}
