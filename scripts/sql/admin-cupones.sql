BEGIN;
CREATE TABLE public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,40}$'),
  type text NOT NULL CHECK (type IN ('percent','fixed')),
  value numeric(12,2) NOT NULL CHECK (value > 0 AND (type <> 'percent' OR value <= 100)),
  minimum_purchase numeric(12,2) NOT NULL DEFAULT 0 CHECK (minimum_purchase >= 0),
  expires_at timestamptz,
  usage_limit integer CHECK (usage_limit > 0),
  is_active boolean NOT NULL DEFAULT true,
  combinable_con_transferencia boolean NOT NULL DEFAULT true,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER coupons_updated BEFORE UPDATE ON public.coupons
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
CREATE POLICY coupons_admin ON public.coupons FOR ALL TO authenticated
 USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
REVOKE ALL ON public.coupons FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.coupons TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.coupons TO service_role;
COMMIT;
