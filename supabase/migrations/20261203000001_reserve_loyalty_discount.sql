CREATE TABLE public.loyalty_discount_redemptions (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  points integer NOT NULL CHECK (points BETWEEN 100 AND 1500 AND points % 100 = 0)
);
CREATE INDEX loyalty_discount_redemptions_user_idx ON public.loyalty_discount_redemptions(user_id);
ALTER TABLE public.loyalty_discount_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.loyalty_discount_redemptions FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.loyalty_balance_for(p_user_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    coalesce((SELECT sum(points) FROM public.purchase_loyalty_points WHERE user_id = p_user_id), 0)
    - coalesce((
      SELECT sum(r.points)
      FROM public.loyalty_discount_redemptions r JOIN public.orders o ON o.id = r.order_id
      WHERE r.user_id = p_user_id AND o.status NOT IN ('cancelled', 'failed', 'refunded')
        AND o.payment_status IS DISTINCT FROM 'refunded'
    ), 0);
$$;
REVOKE ALL ON FUNCTION public.loyalty_balance_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.loyalty_balance_for(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.purchase_loyalty_balance() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.loyalty_balance_for(auth.uid()); $$;

CREATE FUNCTION public.reserve_loyalty_discount(p_order_id uuid, p_user_id uuid, p_points integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 432201));
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR p_points IS NULL OR p_points < 100 OR p_points > 1500 OR p_points % 100 <> 0
     OR v_order.status IS DISTINCT FROM 'pending' OR v_order.payment_method IS DISTINCT FROM 'bank_transfer'
     OR v_order.coupon_id IS NOT NULL
     OR v_order.discount_amount - coalesce(v_order.transfer_discount_amount, 0) IS DISTINCT FROM p_points * 10
  THEN RETURN false; END IF;

  SELECT points INTO v_existing FROM public.loyalty_discount_redemptions WHERE order_id = p_order_id;
  IF FOUND THEN RETURN v_existing = p_points; END IF;
  IF public.loyalty_balance_for(p_user_id) < p_points THEN RETURN false; END IF;
  INSERT INTO public.loyalty_discount_redemptions VALUES (p_order_id, p_user_id, p_points);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_loyalty_discount(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_loyalty_discount(uuid, uuid, integer) TO service_role;
