CREATE TABLE public.loyalty_mission_awards (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mission text NOT NULL CHECK (mission IN ('verified_email', 'profile_photo', 'purchase_review')),
  subject text NOT NULL,
  points integer NOT NULL CHECK (points BETWEEN 1 AND 1500),
  awarded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, mission, subject)
);
ALTER TABLE public.loyalty_mission_awards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.loyalty_mission_awards FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.loyalty_mission_awards TO authenticated;
CREATE POLICY own_loyalty_mission_awards ON public.loyalty_mission_awards
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.loyalty_balance_for(p_user_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    coalesce((SELECT sum(points) FROM public.purchase_loyalty_points WHERE user_id = p_user_id), 0)
    + coalesce((SELECT sum(points) FROM public.loyalty_mission_awards WHERE user_id = p_user_id), 0)
    - coalesce((
      SELECT sum(r.points)
      FROM public.loyalty_discount_redemptions r JOIN public.orders o ON o.id = r.order_id
      WHERE r.user_id = p_user_id AND o.status NOT IN ('cancelled', 'failed', 'refunded')
        AND o.payment_status IS DISTINCT FROM 'refunded'
    ), 0);
$$;

CREATE FUNCTION public.claim_loyalty_mission(p_user_id uuid, p_mission text, p_points integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  awarded integer;
BEGIN
  IF p_user_id IS NULL OR p_points IS NULL OR p_points NOT BETWEEN 1 AND 1500 THEN RETURN 0; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 432201));
  WITH eligible(subject) AS (
    SELECT 'account'
      WHERE p_mission = 'verified_email' AND EXISTS (
        SELECT 1 FROM auth.users WHERE id = p_user_id AND email_confirmed_at IS NOT NULL
      )
    UNION ALL
    SELECT 'account'
      WHERE p_mission = 'profile_photo' AND EXISTS (
        SELECT 1 FROM public.profiles p JOIN storage.objects o
          ON o.bucket_id = 'avatars'
          AND split_part(o.name, '/', 1) = p_user_id::text
          AND right(p.avatar_url, length('/object/public/avatars/' || o.name)) = '/object/public/avatars/' || o.name
        WHERE p.id = p_user_id AND nullif(p.avatar_url, '') IS NOT NULL
      )
    UNION ALL
    SELECT r.product_id::text
      FROM public.reviews r
      WHERE p_mission = 'purchase_review' AND r.user_id = p_user_id AND r.is_approved
        AND EXISTS (
          SELECT 1 FROM public.order_items i JOIN public.orders o ON o.id = i.order_id
          WHERE i.product_id = r.product_id AND i.quantity > 0 AND o.user_id = p_user_id
            AND o.payment_status = 'paid' AND o.status = 'delivered'
        )
  ), inserted AS (
    INSERT INTO public.loyalty_mission_awards (user_id, mission, subject, points)
      SELECT p_user_id, p_mission, subject, p_points FROM eligible
      ON CONFLICT (user_id, mission, subject) DO NOTHING
      RETURNING points
  )
  SELECT coalesce(sum(points), 0)::integer INTO awarded FROM inserted;
  RETURN awarded;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_loyalty_mission(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_loyalty_mission(uuid, text, integer) TO service_role;

-- The moderation flag is used as purchase-review mission evidence.
CREATE FUNCTION public.guard_loyalty_review_moderation() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT coalesce(public.is_admin(auth.uid()), false) THEN
    NEW.is_approved := false;
    NEW.is_verified_purchase := false;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER loyalty_review_moderation_guard
BEFORE INSERT OR UPDATE ON public.reviews
FOR EACH ROW EXECUTE FUNCTION public.guard_loyalty_review_moderation();
