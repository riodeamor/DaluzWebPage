ALTER TABLE public.order_gift_options
  ALTER COLUMN threshold DROP NOT NULL,
  ADD COLUMN points_cost integer CHECK (points_cost IN (1100, 1600, 2200, 2700, 3300)),
  ADD CONSTRAINT one_reward_kind CHECK (num_nonnulls(threshold, points_cost) = 1);

ALTER TABLE public.orders ADD COLUMN point_reward jsonb;
CREATE INDEX orders_point_reward_option_idx ON public.orders ((point_reward->>'id')) WHERE point_reward IS NOT NULL;

CREATE OR REPLACE FUNCTION public.available_order_gifts() RETURNS SETOF public.order_gift_options
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT g.* FROM public.order_gift_options g
  WHERE g.is_active AND g.threshold IS NOT NULL AND g.units > (
    SELECT count(*) FROM public.orders o WHERE o.order_gift->>'id' = g.id::text
      AND (o.status NOT IN ('failed', 'cancelled', 'refunded')
        OR o.payment_status IN ('paid', 'refunded', 'partially_refunded'))
  );
$$;

CREATE FUNCTION public.available_point_rewards() RETURNS SETOF public.order_gift_options
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT g.* FROM public.order_gift_options g
  WHERE g.is_active AND g.points_cost IS NOT NULL AND g.units > (
    SELECT count(*) FROM public.orders o WHERE o.point_reward->>'id' = g.id::text
      AND (o.status NOT IN ('failed', 'cancelled', 'refunded')
        OR o.payment_status IN ('paid', 'refunded', 'partially_refunded'))
  );
$$;
REVOKE ALL ON FUNCTION public.available_point_rewards() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.available_point_rewards() TO service_role;

CREATE OR REPLACE FUNCTION public.loyalty_balance_for(p_user_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    coalesce((SELECT sum(points) FROM public.purchase_loyalty_points WHERE user_id = p_user_id), 0)
    + coalesce((SELECT sum(points) FROM public.loyalty_mission_awards WHERE user_id = p_user_id), 0)
    - coalesce((
      SELECT sum(r.points) FROM public.loyalty_discount_redemptions r
      JOIN public.orders o ON o.id = r.order_id WHERE r.user_id = p_user_id
        AND o.status NOT IN ('cancelled', 'failed', 'refunded') AND o.payment_status IS DISTINCT FROM 'refunded'
    ), 0)
    - coalesce((
      SELECT sum((o.point_reward->>'points')::integer) FROM public.orders o WHERE o.user_id = p_user_id
        AND o.point_reward IS NOT NULL AND o.status NOT IN ('cancelled', 'failed', 'refunded')
        AND o.payment_status IS DISTINCT FROM 'refunded'
    ), 0);
$$;

CREATE FUNCTION public.reserve_point_reward(p_order_id uuid, p_user_id uuid, p_option_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  purchase public.orders%ROWTYPE;
  reward public.order_gift_options%ROWTYPE;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 432201));
  PERFORM pg_catalog.pg_advisory_xact_lock(432203);
  SELECT * INTO purchase FROM public.orders WHERE id = p_order_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR purchase.status IS DISTINCT FROM 'pending' THEN RETURN false; END IF;
  IF purchase.point_reward IS NOT NULL THEN RETURN purchase.point_reward->>'id' = p_option_id::text; END IF;

  SELECT * INTO reward FROM public.available_point_rewards() WHERE id = p_option_id;
  IF NOT FOUND OR public.loyalty_balance_for(p_user_id) < reward.points_cost THEN RETURN false; END IF;

  UPDATE public.orders SET point_reward = jsonb_build_object(
    'id', reward.id, 'points', reward.points_cost, 'product', reward.product_name, 'variety', reward.variety
  ) WHERE id = p_order_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_point_reward(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_point_reward(uuid, uuid, uuid) TO service_role;
