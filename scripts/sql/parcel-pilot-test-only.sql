-- Apply only to the isolated Supabase test project pdxgpfnxsewulpieqdrf.
BEGIN;
CREATE TABLE IF NOT EXISTS public.parcel_pilot_orders (
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  quote_token text NOT NULL CHECK (quote_token ~ '^[0-9a-f]{32}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
ALTER TABLE public.parcel_pilot_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parcel_pilot_orders FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.parcel_pilot_orders TO service_role;
DROP POLICY IF EXISTS parcel_pilot_service_read ON public.parcel_pilot_orders;
CREATE POLICY parcel_pilot_service_read ON public.parcel_pilot_orders FOR SELECT TO service_role USING (true);
DROP POLICY IF EXISTS parcel_pilot_service_insert ON public.parcel_pilot_orders;
CREATE POLICY parcel_pilot_service_insert ON public.parcel_pilot_orders FOR INSERT TO service_role WITH CHECK (true);
COMMIT;
