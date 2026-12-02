BEGIN;

CREATE TABLE IF NOT EXISTS public.order_dispatch_costs (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  cost_cents bigint NOT NULL CHECK (cost_cents BETWEEN 0 AND 99999999999),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_dispatch_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_dispatch_costs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.order_dispatch_costs TO service_role;

COMMIT;
