ALTER TABLE public.loyalty_mission_awards DROP CONSTRAINT loyalty_mission_awards_mission_check,
  ADD CONSTRAINT loyalty_mission_awards_mission_check
  CHECK (mission IN ('verified_email', 'profile_photo', 'purchase_review', 'review_photo', 'product_story'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('loyalty-evidence', 'loyalty-evidence', false, 3500000, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.loyalty_media_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  review_id uuid REFERENCES public.reviews(id) ON DELETE CASCADE,
  mission text NOT NULL CHECK (mission IN ('review_photo', 'product_story')),
  image_path text,
  instagram_handle text,
  status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  points integer NOT NULL CHECK (points BETWEEN 1 AND 1500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, product_id, mission),
  CHECK ((mission = 'review_photo' AND image_path IS NOT NULL AND review_id IS NOT NULL AND instagram_handle IS NULL)
    OR (mission = 'product_story' AND review_id IS NULL AND (image_path IS NOT NULL OR instagram_handle IS NOT NULL)))
);
CREATE INDEX loyalty_media_review_idx ON public.loyalty_media_submissions(review_id) WHERE status = 'approved';
ALTER TABLE public.loyalty_media_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.loyalty_media_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT(id, user_id, product_id, order_id, mission, status, points, created_at) ON public.loyalty_media_submissions TO authenticated;
GRANT ALL ON public.loyalty_media_submissions TO service_role;
CREATE POLICY own_loyalty_media ON public.loyalty_media_submissions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE FUNCTION public.moderate_loyalty_media(p_id uuid, p_approve boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  entry public.loyalty_media_submissions%ROWTYPE;
BEGIN
  SELECT * INTO entry FROM public.loyalty_media_submissions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR entry.status <> 'pending' THEN RETURN false; END IF;
  IF NOT p_approve THEN
    UPDATE public.loyalty_media_submissions SET status = 'rejected' WHERE id = p_id;
    RETURN true;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.orders o JOIN public.order_items i ON i.order_id = o.id
    WHERE o.id = entry.order_id AND o.user_id = entry.user_id AND o.status = 'delivered'
      AND o.payment_status = 'paid' AND i.product_id = entry.product_id AND i.quantity > 0
  ) OR (entry.mission = 'review_photo' AND NOT EXISTS (
    SELECT 1 FROM public.reviews r WHERE r.id = entry.review_id AND r.is_approved
      AND r.user_id = entry.user_id AND r.product_id = entry.product_id
  )) THEN RETURN false; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(entry.user_id::text, 432201));
  INSERT INTO public.loyalty_mission_awards (user_id, mission, subject, points)
    VALUES (entry.user_id, entry.mission, entry.product_id::text, entry.points)
    ON CONFLICT (user_id, mission, subject) DO NOTHING;
  UPDATE public.loyalty_media_submissions SET status = 'approved' WHERE id = p_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.moderate_loyalty_media(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_loyalty_media(uuid, boolean) TO service_role;
