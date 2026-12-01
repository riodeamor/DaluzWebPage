-- LOCAL PROPOSAL ONLY. Creates a separate model; no legacy zone/rate/config updates.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.shipping_regions') IS NOT NULL OR to_regclass('public.shipping_policy') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('shipping_text_key','shipping_coverage_valid','shipping_coverages_overlap','shipping_region_guard','shipping_policy_guard','resolve_shipping_destination')) THEN
  RAISE EXCEPTION 'Configurable shipping object already exists; compare before applying';
 END IF;
END $guard$;

CREATE TABLE public.shipping_policy(
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 enabled boolean NOT NULL DEFAULT false,
 free_shipping_threshold_ars numeric(12,2) NOT NULL CHECK(free_shipping_threshold_ars BETWEEN 0 AND 999999999),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.shipping_regions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 rate_ars numeric(12,2) CHECK(rate_ars BETWEEN 0 AND 999999999),
 carrier_id uuid REFERENCES public.shipping_carriers(id) ON DELETE RESTRICT,
 is_active boolean NOT NULL DEFAULT false,
 coverage jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(coverage)='array' AND jsonb_array_length(coverage)<=100),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX shipping_region_name_unique ON public.shipping_regions(lower(trim(name)));
-- New setting only. Legacy free_shipping_threshold=50001 and rate threshold=77000 stay intact.
INSERT INTO public.shipping_policy(id,enabled,free_shipping_threshold_ars) VALUES(true,false,90000);

CREATE FUNCTION public.shipping_text_key(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT
SET search_path=public,pg_temp AS $$
 SELECT lower(regexp_replace(regexp_replace(normalize(trim(value),NFD),U&'[\0300-\036f]','','g'),'\s+',' ','g'));
$$;
CREATE FUNCTION public.shipping_coverage_valid(c jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE
SET search_path=public,pg_temp AS $$
BEGIN
 IF jsonb_typeof(c) IS DISTINCT FROM 'object' OR NOT(c ?& ARRAY['province','city','postal_from','postal_to']) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(c) k WHERE k NOT IN ('province','city','postal_from','postal_to')) THEN RETURN false; END IF;
 IF jsonb_typeof(c->'province') NOT IN ('string','null') OR jsonb_typeof(c->'city') NOT IN ('string','null')
 OR jsonb_typeof(c->'postal_from') NOT IN ('number','null') OR jsonb_typeof(c->'postal_to') NOT IN ('number','null') THEN RETURN false; END IF;
 IF (c->>'province' IS NOT NULL AND (length(trim(c->>'province')) NOT BETWEEN 1 AND 120 OR c->>'province' ~ '[[:cntrl:]]'))
 OR (c->>'city' IS NOT NULL AND (length(trim(c->>'city')) NOT BETWEEN 1 AND 120 OR c->>'city' ~ '[[:cntrl:]]')) THEN RETURN false; END IF;
 IF c->>'city' IS NOT NULL AND c->>'province' IS NULL THEN RETURN false; END IF;
 IF (c->>'postal_from' IS NULL) <> (c->>'postal_to' IS NULL) THEN RETURN false; END IF;
 IF c->>'province' IS NULL AND c->>'postal_from' IS NULL THEN RETURN false; END IF;
 IF c->>'postal_from' IS NOT NULL THEN
  IF (c->>'postal_from')::numeric NOT BETWEEN 0 AND 9999 OR (c->>'postal_to')::numeric NOT BETWEEN 0 AND 9999
   OR (c->>'postal_from')::numeric <> trunc((c->>'postal_from')::numeric)
   OR (c->>'postal_to')::numeric <> trunc((c->>'postal_to')::numeric)
   OR (c->>'postal_from')::numeric > (c->>'postal_to')::numeric THEN RETURN false; END IF;
 END IF;
 RETURN true;
END;
$$;
CREATE FUNCTION public.shipping_coverages_overlap(a jsonb,b jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path=public,pg_temp AS $$
 SELECT NOT(
  (a->>'province' IS NOT NULL AND b->>'province' IS NOT NULL AND a->>'province' <> b->>'province') OR
  (a->>'city' IS NOT NULL AND b->>'city' IS NOT NULL AND a->>'city' <> b->>'city') OR
  (a->>'postal_from' IS NOT NULL AND b->>'postal_from' IS NOT NULL AND
   ((a->>'postal_to')::integer < (b->>'postal_from')::integer OR (b->>'postal_to')::integer < (a->>'postal_from')::integer))
 );
$$;
CREATE FUNCTION public.shipping_region_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE c jsonb; normal jsonb; i integer; j integer;
BEGIN
 -- Serialize activation/coverage edits; subsequent volatile SPI queries see committed competitors.
 PERFORM pg_advisory_xact_lock(20261013,904);
 IF TG_OP='UPDATE' THEN
  IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'No se cambia el ID de una región'; END IF;
  NEW.version:=OLD.version+1; NEW.created_at:=OLD.created_at;
 ELSE NEW.version:=1; END IF;
 NEW.updated_at:=now(); NEW.name:=trim(NEW.name);
 IF jsonb_typeof(NEW.coverage) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.coverage)>100 THEN RAISE EXCEPTION 'Cobertura inválida'; END IF;
 FOR c IN SELECT value FROM jsonb_array_elements(NEW.coverage) LOOP
  IF NOT public.shipping_coverage_valid(c) THEN RAISE EXCEPTION 'Cobertura inválida: provincia, localidad y/o rango postal'; END IF;
 END LOOP;
 SELECT coalesce(jsonb_agg(jsonb_build_object('province',public.shipping_text_key(value->>'province'),
  'city',public.shipping_text_key(value->>'city'),'postal_from',value->'postal_from','postal_to',value->'postal_to')),'[]')
 INTO normal FROM jsonb_array_elements(NEW.coverage);
 NEW.coverage:=normal;
 FOR i IN 0..jsonb_array_length(NEW.coverage)-1 LOOP
  FOR j IN i+1..jsonb_array_length(NEW.coverage)-1 LOOP
   IF public.shipping_coverages_overlap(NEW.coverage->i,NEW.coverage->j) THEN RAISE EXCEPTION 'Coberturas superpuestas dentro de la región'; END IF;
  END LOOP;
 END LOOP;
 IF NEW.is_active THEN
  IF jsonb_array_length(NEW.coverage)=0 OR NOT EXISTS(
   SELECT 1 FROM shipping_services s JOIN shipping_manual_rates r ON r.service_id=s.id AND r.is_active
   JOIN shipping_dispatch_points p ON p.id=s.dispatch_point_id AND p.is_active
   JOIN shipping_carriers c ON c.id=s.carrier_id AND c.is_active WHERE s.region_id=NEW.id
  ) THEN RAISE EXCEPTION 'Para activar región: cobertura y tarifa manual confirmada con origen y transportista válidos'; END IF;
  IF EXISTS(SELECT 1 FROM public.shipping_regions r CROSS JOIN LATERAL jsonb_array_elements(r.coverage) a
    CROSS JOIN LATERAL jsonb_array_elements(NEW.coverage) b WHERE r.is_active AND r.id<>NEW.id
    AND (a.value->>'city' IS NULL) = (b.value->>'city' IS NULL)
    AND (a.value->>'postal_from' IS NULL) = (b.value->>'postal_from' IS NULL)
    AND public.shipping_coverages_overlap(a.value,b.value)) THEN
   RAISE EXCEPTION 'La cobertura se superpone con otra región activa del mismo nivel';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER shipping_region_validation BEFORE INSERT OR UPDATE ON public.shipping_regions
FOR EACH ROW EXECUTE FUNCTION public.shipping_region_guard();
CREATE FUNCTION public.shipping_policy_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(20261013,904);
 IF NEW.enabled AND (NEW.default_dispatch_point_id IS NULL OR NEW.packaging_weight_g IS NULL
 OR NOT EXISTS(SELECT 1 FROM shipping_dispatch_points WHERE id=NEW.default_dispatch_point_id AND is_active)
 OR NOT EXISTS(SELECT 1 FROM shipping_services s JOIN shipping_regions r ON r.id=s.region_id AND r.is_active
 JOIN shipping_manual_rates t ON t.service_id=s.id AND t.is_active JOIN shipping_carriers c ON c.id=s.carrier_id AND c.is_active
 WHERE s.is_active AND s.dispatch_point_id=NEW.default_dispatch_point_id)) THEN
  RAISE EXCEPTION 'Configurá al menos una región activa antes de habilitar el modelo';
 END IF;
 NEW.version:=OLD.version+1; NEW.updated_at:=now(); RETURN NEW;
END;
$$;
CREATE TRIGGER shipping_policy_validation BEFORE UPDATE ON public.shipping_policy
FOR EACH ROW EXECUTE FUNCTION public.shipping_policy_guard();

CREATE FUNCTION public.resolve_shipping_destination(p_country text,p_province text,p_city text,p_postal integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE policy public.shipping_policy; r public.shipping_regions; c jsonb;
 chosen public.shipping_regions; matched integer:=0; uncertain boolean:=false; exact boolean;
 result jsonb;
BEGIN
 SELECT * INTO policy FROM public.shipping_policy WHERE id=true;
 result:=jsonb_build_object('threshold',policy.free_shipping_threshold_ars,'region_id',NULL,'rate_ars',NULL,
  'region_name',NULL,'carrier_name',NULL,'message','Este destino requiere coordinar el envío.');
 IF NOT FOUND OR NOT policy.enabled THEN RETURN result; END IF;
 IF public.shipping_text_key(coalesce(nullif(trim(p_country),''),'Argentina')) NOT IN ('argentina','ar','arg') THEN RETURN result; END IF;
 IF p_postal IS NOT NULL AND p_postal NOT BETWEEN 0 AND 9999 THEN RETURN result; END IF;
 p_province:=nullif(public.shipping_text_key(p_province),''); p_city:=nullif(public.shipping_text_key(p_city),'');
 FOR r IN SELECT * FROM public.shipping_regions WHERE is_active LOOP
  exact:=false;
  FOR c IN SELECT value FROM jsonb_array_elements(r.coverage) LOOP
   IF c->>'province' IS NOT NULL AND p_province IS NOT NULL AND c->>'province'<>p_province THEN CONTINUE; END IF;
   IF c->>'city' IS NOT NULL AND p_city IS NOT NULL AND c->>'city'<>p_city THEN CONTINUE; END IF;
   IF c->>'postal_from' IS NOT NULL AND p_postal IS NOT NULL AND p_postal NOT BETWEEN (c->>'postal_from')::integer AND (c->>'postal_to')::integer THEN CONTINUE; END IF;
   IF (c->>'province' IS NOT NULL AND p_province IS NULL) OR (c->>'city' IS NOT NULL AND p_city IS NULL)
    OR (c->>'postal_from' IS NOT NULL AND p_postal IS NULL) THEN uncertain:=true;
   ELSE exact:=true; END IF;
  END LOOP;
  IF exact THEN matched:=matched+1; chosen:=r; END IF;
 END LOOP;
 IF uncertain OR matched<>1 THEN RETURN result; END IF;
 IF chosen.rate_ars IS NULL OR chosen.carrier_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.shipping_carriers WHERE id=chosen.carrier_id AND is_active) THEN RETURN result; END IF;
 RETURN result || jsonb_build_object('region_id',chosen.id,'rate_ars',chosen.rate_ars,'region_name',chosen.name,
  'carrier_name',(SELECT name FROM public.shipping_carriers WHERE id=chosen.carrier_id),'message',NULL);
END;
$$;

ALTER TABLE public.shipping_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_regions ENABLE ROW LEVEL SECURITY;
CREATE POLICY shipping_policy_admin_read ON public.shipping_policy FOR SELECT TO authenticated USING(public.is_admin(auth.uid()));
CREATE POLICY shipping_policy_admin_update ON public.shipping_policy FOR UPDATE TO authenticated USING(public.is_admin(auth.uid())) WITH CHECK(public.is_admin(auth.uid()));
CREATE POLICY shipping_regions_admin ON public.shipping_regions FOR ALL TO authenticated USING(public.is_admin(auth.uid())) WITH CHECK(public.is_admin(auth.uid()));
REVOKE ALL ON public.shipping_regions,public.shipping_policy FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.shipping_regions TO authenticated;
GRANT SELECT,UPDATE ON public.shipping_policy TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.shipping_regions,public.shipping_policy TO service_role;
REVOKE ALL ON FUNCTION public.resolve_shipping_destination(text,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_shipping_destination(text,text,text,integer) TO service_role;
REVOKE ALL ON FUNCTION public.shipping_region_guard(),public.shipping_policy_guard() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.shipping_text_key(text),public.shipping_coverage_valid(jsonb),public.shipping_coverages_overlap(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.shipping_text_key(text),public.shipping_coverage_valid(jsonb),public.shipping_coverages_overlap(jsonb,jsonb) TO authenticated,service_role;
COMMIT;
