CREATE TABLE public.order_gift_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  threshold integer NOT NULL CHECK (threshold IN (45000, 88000)),
  product_name text NOT NULL CHECK (length(trim(product_name)) BETWEEN 1 AND 120),
  variety text,
  units integer NOT NULL DEFAULT 0 CHECK (units >= 0),
  length_cm numeric NOT NULL CHECK (length_cm > 0),
  width_cm numeric NOT NULL CHECK (width_cm > 0),
  height_cm numeric NOT NULL CHECK (height_cm > 0),
  weight_g integer NOT NULL CHECK (weight_g > 0),
  is_active boolean NOT NULL DEFAULT false
);
ALTER TABLE public.order_gift_options ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_gift_options FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_gift_options TO service_role;

ALTER TABLE public.orders ADD COLUMN order_gift jsonb;
CREATE INDEX orders_gift_option_idx ON public.orders ((order_gift->>'id')) WHERE order_gift IS NOT NULL;

CREATE FUNCTION public.available_order_gifts() RETURNS SETOF public.order_gift_options
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT g.* FROM public.order_gift_options g
  WHERE g.is_active AND g.units > (
    SELECT count(*) FROM public.orders o WHERE o.order_gift->>'id' = g.id::text
      AND (o.status NOT IN ('failed', 'cancelled', 'refunded')
        OR o.payment_status IN ('paid', 'refunded', 'partially_refunded'))
  );
$$;
REVOKE ALL ON FUNCTION public.available_order_gifts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.available_order_gifts() TO service_role;

CREATE FUNCTION public.reserve_order_gift(p_order_id uuid, p_option_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  purchase public.orders%ROWTYPE;
  gift public.order_gift_options%ROWTYPE;
  net_products numeric;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(432202);
  SELECT * INTO purchase FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR purchase.status IS DISTINCT FROM 'pending' THEN RETURN false; END IF;
  IF purchase.order_gift IS NOT NULL THEN RETURN purchase.order_gift->>'id' = p_option_id::text; END IF;

  net_products := purchase.subtotal - purchase.discount_amount + coalesce(purchase.transfer_discount_amount, 0);
  SELECT * INTO gift FROM public.available_order_gifts() WHERE id = p_option_id;
  IF NOT FOUND OR gift.threshold > net_products OR gift.threshold IS DISTINCT FROM (
    SELECT max(threshold) FROM public.available_order_gifts() WHERE threshold <= net_products
  ) THEN RETURN false; END IF;

  UPDATE public.orders SET order_gift = jsonb_build_object(
    'id', gift.id, 'threshold', gift.threshold, 'product', gift.product_name, 'variety', gift.variety
  ) WHERE id = p_order_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_order_gift(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_order_gift(uuid, uuid) TO service_role;
