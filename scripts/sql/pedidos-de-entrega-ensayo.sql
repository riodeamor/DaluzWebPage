BEGIN;
CREATE TABLE IF NOT EXISTS public.delivery_rehearsal_orders (
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  delivery jsonb NOT NULL,
  totals jsonb NOT NULL,
  coupon_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
ALTER TABLE public.delivery_rehearsal_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_rehearsal_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.delivery_rehearsal_orders TO service_role;
COMMIT;
