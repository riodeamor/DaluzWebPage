BEGIN;

ALTER TABLE public.shipping_services
  ADD COLUMN IF NOT EXISTS volumetric_divisor integer CHECK (volumetric_divisor > 0),
  ADD COLUMN IF NOT EXISTS parcel_pilot jsonb;
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_quote jsonb;

COMMIT;
