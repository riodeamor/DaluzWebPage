CREATE TABLE public.purchase_loyalty_points (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  points integer NOT NULL CHECK (points >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX purchase_loyalty_points_user_id_idx ON public.purchase_loyalty_points (user_id);
ALTER TABLE public.purchase_loyalty_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.purchase_loyalty_points FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.purchase_loyalty_points TO authenticated;
CREATE POLICY purchase_loyalty_points_owner ON public.purchase_loyalty_points
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE FUNCTION public.purchase_loyalty_balance() RETURNS bigint
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT coalesce(sum(points), 0)
  FROM public.purchase_loyalty_points
  WHERE user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.purchase_loyalty_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_loyalty_balance() TO authenticated;

CREATE FUNCTION public.sync_purchase_loyalty_points() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- Accrue prospectively when an order first becomes both paid and delivered.
  IF NEW.user_id IS NOT NULL AND NEW.currency = 'ARS'
     AND NEW.payment_status = 'paid' AND NEW.status = 'delivered' THEN
    IF OLD.payment_status IS DISTINCT FROM 'paid' OR OLD.status IS DISTINCT FROM 'delivered'
       OR EXISTS (SELECT 1 FROM public.purchase_loyalty_points WHERE order_id = NEW.id) THEN
      INSERT INTO public.purchase_loyalty_points (order_id, user_id, points)
      VALUES (NEW.id, NEW.user_id, floor(greatest(0, NEW.subtotal - coalesce(NEW.discount_amount, 0)) / 220)::integer)
      ON CONFLICT (order_id) DO UPDATE
      SET user_id = EXCLUDED.user_id, points = EXCLUDED.points, updated_at = now();
    END IF;
  ELSIF NEW.user_id IS NULL OR NEW.currency IS DISTINCT FROM 'ARS'
     OR NEW.payment_status IS DISTINCT FROM 'partially_refunded'
     OR NEW.status IN ('cancelled', 'refunded', 'failed', 'disputed') THEN
    UPDATE public.purchase_loyalty_points SET points = 0, updated_at = now()
    WHERE order_id = NEW.id AND points <> 0;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_purchase_loyalty_points() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER order_purchase_loyalty_points
AFTER UPDATE OF payment_status, status, subtotal, discount_amount, user_id, currency
ON public.orders FOR EACH ROW EXECUTE FUNCTION public.sync_purchase_loyalty_points();
