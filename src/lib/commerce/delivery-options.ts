import { quoteCartParcels } from "./parcel-quote";
import { calculateQuote, type Coupon } from "./pricing";

type ParcelQuoteInputs = Parameters<typeof quoteCartParcels>;
type DeliveryService = ParcelQuoteInputs[3][number] & (
  { modality: "domicile" } |
  { modality: "branch"; branchName: string; branchAddress: string; branchPostalCode: string }
) & { name: string; eligibleForFreeShipping: boolean };

export function quoteDeliveryOptions({
  items, catalog, boxes, services, coupon, threshold,
}: {
  items: (ParcelQuoteInputs[0][number] & { price: number })[];
  catalog: ParcelQuoteInputs[1];
  boxes: ParcelQuoteInputs[2];
  services: readonly DeliveryService[];
  coupon: Coupon | null;
  threshold: number | null;
}) {
  const byId = new Map(services.map(service => [service.id, service]));
  return quoteCartParcels(items, catalog, boxes, services).map(({ serviceId, amountArs, parcels }) => {
    const service = byId.get(serviceId)!;
    const totals = calculateQuote(items, coupon, false, {}, amountArs,
      service.eligibleForFreeShipping ? threshold : null);
    const destination = service.modality === "branch"
      ? { name: service.branchName, address: service.branchAddress, postalCode: service.branchPostalCode }
      : null;
    return {
      serviceId,
      name: service.name,
      modality: service.modality,
      destination,
      carrierCostArs: amountArs,
      customerShippingArs: totals.shipping ?? amountArs,
      eligibleForFreeShipping: service.eligibleForFreeShipping,
      parcels,
    };
  });
}
