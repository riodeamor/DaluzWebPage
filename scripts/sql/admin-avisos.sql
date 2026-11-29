-- Separate local proposal. Creates the source, never imports or publishes content.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF to_regclass('public.announcements') IS NOT NULL THEN
  RAISE EXCEPTION 'Announcement source exists; compare and preserve its content';
 END IF;
 IF to_regprocedure('public.is_admin(uuid)') IS NULL OR to_regprocedure('public.update_updated_at_column()') IS NULL THEN
  RAISE EXCEPTION 'Published admin/timestamp helpers are required';
 END IF;
END;
$guard$;
CREATE TABLE public.announcements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 message text NOT NULL CHECK(length(trim(message)) BETWEEN 1 AND 500),
 kind text NOT NULL DEFAULT 'general' CHECK(kind IN ('general','free_shipping')),
 link text CHECK(link IS NULL OR (length(link)<=2000 AND (link ~ '^/[^/]' OR link='/' OR link ~ '^https://'))),
 is_active boolean NOT NULL DEFAULT false,
 sort_order integer NOT NULL DEFAULT 0 CHECK(sort_order>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX announcements_active_order ON public.announcements(sort_order,id) WHERE is_active;
CREATE TRIGGER announcements_updated BEFORE UPDATE ON public.announcements
 FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
CREATE POLICY announcements_admin ON public.announcements FOR ALL TO authenticated
 USING(public.is_admin(auth.uid())) WITH CHECK(public.is_admin(auth.uid()));
CREATE POLICY announcements_public ON public.announcements FOR SELECT TO anon,authenticated USING(is_active);
REVOKE ALL ON public.announcements FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.announcements TO anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.announcements TO authenticated,service_role;
COMMIT;
