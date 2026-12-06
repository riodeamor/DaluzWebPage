ALTER TABLE public.orders ADD COLUMN standalone_point_rewards jsonb;
ALTER TABLE public.orders ADD CONSTRAINT standalone_point_rewards_array
  CHECK (standalone_point_rewards IS NULL OR (
    jsonb_typeof(standalone_point_rewards) = 'array' AND jsonb_array_length(standalone_point_rewards) BETWEEN 1 AND 10
    AND subtotal = 0 AND discount_amount = 0 AND shipping_amount = total_amount
    AND shipping_amount > 0 AND payment_method = 'bank_transfer'
  ));
CREATE INDEX standalone_point_rewards_idx ON public.orders USING gin(standalone_point_rewards)
  WHERE standalone_point_rewards IS NOT NULL;

CREATE OR REPLACE FUNCTION public.available_point_rewards() RETURNS SETOF public.order_gift_options
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT g.* FROM public.order_gift_options g
  WHERE g.is_active AND g.points_cost IS NOT NULL AND g.units > (
    SELECT count(*) FROM public.orders o
    WHERE (o.point_reward->>'id' = g.id::text OR o.standalone_point_rewards @> jsonb_build_array(jsonb_build_object('id', g.id)))
      AND (o.status NOT IN ('failed', 'cancelled', 'refunded')
        OR o.payment_status IN ('paid', 'refunded', 'partially_refunded'))
  );
$$;

ALTER FUNCTION public.loyalty_balance_for(uuid) RENAME TO loyalty_balance_before_standalone;
REVOKE ALL ON FUNCTION public.loyalty_balance_before_standalone(uuid) FROM service_role;
CREATE FUNCTION public.loyalty_balance_for(p_user_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.loyalty_balance_before_standalone(p_user_id) - coalesce((
    SELECT sum(200 + (
      SELECT sum((r.value->>'points')::integer) FROM jsonb_array_elements(o.standalone_point_rewards) r
    ))
    FROM public.orders o WHERE o.user_id = p_user_id AND o.standalone_point_rewards IS NOT NULL
      AND o.status NOT IN ('cancelled', 'failed', 'refunded') AND o.payment_status IS DISTINCT FROM 'refunded'
  ), 0);
$$;
REVOKE ALL ON FUNCTION public.loyalty_balance_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.loyalty_balance_for(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.purchase_loyalty_balance() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.loyalty_balance_for(auth.uid()); $$;

CREATE FUNCTION public.reserve_standalone_rewards(p_order_id uuid, p_user_id uuid, p_option_ids uuid[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  purchase public.orders%ROWTYPE;
  selection jsonb;
  total_points integer;
  found_count integer;
BEGIN
  IF coalesce(cardinality(p_option_ids), 0) NOT BETWEEN 1 AND 10
     OR cardinality(p_option_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_option_ids) id)
  THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 432201));
  PERFORM pg_catalog.pg_advisory_xact_lock(432203);
  SELECT * INTO purchase FROM public.orders WHERE id = p_order_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR purchase.status IS DISTINCT FROM 'pending' OR purchase.payment_method IS DISTINCT FROM 'bank_transfer'
     OR purchase.payment_status IS DISTINCT FROM 'awaiting_transfer' OR purchase.subtotal <> 0
     OR purchase.discount_amount <> 0 OR purchase.total_amount <= 0
     OR purchase.shipping_amount IS DISTINCT FROM purchase.total_amount
     OR purchase.point_reward IS NOT NULL OR purchase.order_gift IS NOT NULL OR purchase.coupon_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.order_items WHERE order_id = purchase.id)
  THEN RETURN false; END IF;

  IF purchase.standalone_point_rewards IS NOT NULL THEN
    RETURN (SELECT array_agg((value->>'id')::uuid ORDER BY (value->>'id')::uuid)
      FROM jsonb_array_elements(purchase.standalone_point_rewards)) = (SELECT array_agg(id ORDER BY id) FROM unnest(p_option_ids) id);
  END IF;
  SELECT count(*), 200 + sum(g.points_cost),
    jsonb_agg(jsonb_build_object('id', g.id, 'product', g.product_name, 'variety', g.variety, 'points', g.points_cost) ORDER BY g.id)
  INTO found_count, total_points, selection
  FROM public.available_point_rewards() g WHERE g.id = ANY(p_option_ids);
  IF found_count <> cardinality(p_option_ids) OR public.loyalty_balance_for(p_user_id) < total_points THEN RETURN false; END IF;
  UPDATE public.orders SET standalone_point_rewards = selection WHERE id = p_order_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_standalone_rewards(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_standalone_rewards(uuid, uuid, uuid[]) TO service_role;

ALTER FUNCTION public.confirm_order_payment_once(uuid, jsonb, jsonb) RENAME TO confirm_purchase_payment_once;
REVOKE ALL ON FUNCTION public.confirm_purchase_payment_once(uuid, jsonb, jsonb) FROM service_role;
CREATE FUNCTION public.confirm_order_payment_once(
  p_order_id uuid, p_expected jsonb, p_payment jsonb DEFAULT '{}'::jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  purchase public.orders%ROWTYPE;
BEGIN
  SELECT * INTO purchase FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF purchase.standalone_point_rewards IS NULL THEN
    RETURN public.confirm_purchase_payment_once(p_order_id, p_expected, p_payment);
  END IF;
  IF p_payment->>'mercadopago_payment_id' IS NOT NULL THEN RAISE EXCEPTION 'Order requires bank transfer'; END IF;
  IF purchase.payment_status IN ('paid', 'refunded', 'partially_refunded') THEN RETURN false; END IF;
  IF purchase.status IS DISTINCT FROM 'pending' OR purchase.payment_status IS DISTINCT FROM 'awaiting_transfer'
     OR purchase.checkout_ready IS DISTINCT FROM true OR purchase.total_amount IS DISTINCT FROM (p_expected->>'total_amount')::numeric
     OR purchase.updated_at IS DISTINCT FROM (p_expected->>'updated_at')::timestamptz
     OR purchase.status IS DISTINCT FROM p_expected->>'status'
     OR purchase.payment_status IS DISTINCT FROM p_expected->>'payment_status'
     OR purchase.currency IS DISTINCT FROM p_expected->>'currency'
  THEN RAISE EXCEPTION 'Order changed during confirmation' USING ERRCODE = '40001'; END IF;
  UPDATE public.orders SET status = 'paid', payment_status = 'paid', updated_at = now() WHERE id = p_order_id;
  INSERT INTO public.payment_effects(order_id, kind) VALUES (p_order_id, 'order_confirmation');
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_order_payment_once(uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_order_payment_once(uuid, jsonb, jsonb) TO service_role;
