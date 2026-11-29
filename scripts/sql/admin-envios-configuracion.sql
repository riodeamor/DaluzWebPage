-- Editable shipping configuration for Admin. The manual model starts disabled.

BEGIN;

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


CREATE TABLE public.shipping_dispatch_points(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 province text NOT NULL, city text NOT NULL, address text, postal_code text,
 is_active boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(address IS NULL OR length(trim(address)) BETWEEN 1 AND 240),
 CHECK(postal_code IS NULL OR postal_code ~* '^(\d{4}|[A-Z]\d{4}[A-Z]{3})$'),
 CHECK(NOT is_active OR (address IS NOT NULL AND postal_code IS NOT NULL))
);
INSERT INTO public.shipping_dispatch_points(name,province,city) VALUES
 ('Río Ceballos','Córdoba','Río Ceballos'),('Unquillo','Córdoba','Unquillo'),('Córdoba Capital','Córdoba','Córdoba Capital');
ALTER TABLE public.shipping_policy ADD COLUMN default_dispatch_point_id uuid REFERENCES public.shipping_dispatch_points(id) ON DELETE RESTRICT,
 ADD COLUMN packaging_weight_g integer CHECK(packaging_weight_g>0 AND packaging_weight_g<=100000000),
 ADD COLUMN free_shipping_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.shipping_services(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 region_id uuid REFERENCES public.shipping_regions(id) ON DELETE RESTRICT,
 dispatch_point_id uuid REFERENCES public.shipping_dispatch_points(id) ON DELETE RESTRICT,
 carrier_id uuid REFERENCES public.shipping_carriers(id) ON DELETE RESTRICT,
 modality text NOT NULL CHECK(modality IN ('domicile','branch')),
 branch_name text, branch_address text, branch_postal_code text,
 oca_coverage_reference text CHECK(length(trim(oca_coverage_reference)) BETWEEN 1 AND 240),
 eligible_for_free_shipping boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(branch_postal_code IS NULL OR branch_postal_code ~* '^(\d{4}|[A-Z]\d{4}[A-Z]{3})$'),
 CHECK(NOT is_active OR (region_id IS NOT NULL AND dispatch_point_id IS NOT NULL AND carrier_id IS NOT NULL
 AND (modality='domicile' OR (length(trim(branch_name))>0 AND length(trim(branch_address))>0 AND branch_postal_code IS NOT NULL))))
);
CREATE TABLE public.shipping_manual_rates(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_id uuid REFERENCES public.shipping_services(id) ON DELETE RESTRICT,
 weight_from_g integer CHECK(weight_from_g>=0 AND weight_from_g<100000000), weight_to_g integer CHECK(weight_to_g>0 AND weight_to_g<=100000000),
 rate_ars numeric(12,2) CHECK(rate_ars BETWEEN 0 AND 999999999), confirmed_reference text, confirmed_on date,
 is_active boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(weight_from_g IS NULL OR weight_to_g IS NULL OR weight_from_g<weight_to_g),
 CHECK(NOT is_active OR (service_id IS NOT NULL AND weight_from_g IS NOT NULL AND weight_to_g IS NOT NULL
 AND rate_ars IS NOT NULL AND length(trim(confirmed_reference))>0 AND confirmed_on IS NOT NULL))
);
CREATE TABLE public.shipping_item_weights(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
 variant_id uuid REFERENCES public.product_variants(id) ON DELETE RESTRICT,
 weight_g integer CHECK(weight_g>0 AND weight_g<=100000000), is_active boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE NULLS NOT DISTINCT(product_id,variant_id), CHECK(NOT is_active OR weight_g IS NOT NULL)
);

CREATE FUNCTION public.manual_shipping_free_available() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM shipping_policy p JOIN shipping_dispatch_points o ON o.id=p.default_dispatch_point_id AND o.is_active
 JOIN shipping_services s ON s.dispatch_point_id=o.id AND s.is_active AND s.eligible_for_free_shipping
 JOIN shipping_regions g ON g.id=s.region_id AND g.is_active JOIN shipping_carriers c ON c.id=s.carrier_id AND c.is_active
 JOIN shipping_manual_rates r ON r.service_id=s.id AND r.is_active WHERE p.id=true AND p.enabled AND p.free_shipping_enabled AND p.packaging_weight_g IS NOT NULL);
$$;

-- One global configuration lock serializes concurrent edits and quote acceptance.
CREATE FUNCTION public.shipping_manual_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(20261013,904);
 IF TG_OP='UPDATE' THEN NEW.version:=OLD.version+1; NEW.updated_at:=now(); END IF;
 IF TG_TABLE_NAME='shipping_services' AND NEW.is_active THEN
  IF NOT EXISTS(SELECT 1 FROM shipping_dispatch_points WHERE id=NEW.dispatch_point_id AND is_active)
  OR NOT EXISTS(SELECT 1 FROM shipping_regions WHERE id=NEW.region_id AND is_active)
  OR NOT EXISTS(SELECT 1 FROM shipping_carriers WHERE id=NEW.carrier_id AND is_active) THEN
   RAISE EXCEPTION 'Servicio requiere origen, región y transportista activos';
  END IF;
  IF NEW.modality='branch' AND (NEW.branch_name IS NULL OR NEW.branch_address IS NULL OR NEW.branch_postal_code IS NULL) THEN
   RAISE EXCEPTION 'Completá los datos de la sucursal';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM shipping_manual_rates WHERE service_id=NEW.id AND is_active) THEN RAISE EXCEPTION 'Confirmá una tarifa antes de activar servicio'; END IF;
  IF EXISTS(SELECT 1 FROM shipping_services s WHERE s.id<>NEW.id AND s.is_active AND s.region_id=NEW.region_id
   AND s.dispatch_point_id=NEW.dispatch_point_id AND s.carrier_id=NEW.carrier_id AND s.modality=NEW.modality
   AND (NEW.modality='domicile' OR lower(trim(s.branch_address))=lower(trim(NEW.branch_address)))) THEN
   RAISE EXCEPTION 'Servicio activo ambiguo o duplicado';
  END IF;
 ELSIF TG_TABLE_NAME='shipping_manual_rates' AND NEW.is_active THEN
  IF NEW.service_id IS NULL OR NEW.rate_ars IS NULL OR NEW.weight_from_g IS NULL OR NEW.weight_to_g IS NULL
  OR NEW.confirmed_reference IS NULL OR NEW.confirmed_on IS NULL THEN RAISE EXCEPTION 'Tarifa incompleta o sin confirmar'; END IF;
  IF NOT EXISTS(SELECT 1 FROM shipping_services s JOIN shipping_dispatch_points p ON p.id=s.dispatch_point_id AND p.is_active
   JOIN shipping_carriers c ON c.id=s.carrier_id AND c.is_active WHERE s.id=NEW.service_id AND s.region_id IS NOT NULL
   AND (s.modality='domicile' OR (length(trim(s.branch_name))>0 AND length(trim(s.branch_address))>0 AND s.branch_postal_code IS NOT NULL))) THEN
    RAISE EXCEPTION 'La tarifa requiere un servicio completo y un origen válido'; END IF;
  IF EXISTS(SELECT 1 FROM shipping_manual_rates r WHERE r.id<>NEW.id AND r.is_active AND r.service_id=NEW.service_id
   AND NEW.weight_from_g<r.weight_to_g AND r.weight_from_g<NEW.weight_to_g) THEN RAISE EXCEPTION 'Los rangos de peso se superponen'; END IF;
 ELSIF TG_TABLE_NAME='shipping_item_weights' THEN
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM product_variants WHERE id=NEW.variant_id AND product_id=NEW.product_id) THEN
   RAISE EXCEPTION 'La variante no pertenece al producto'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER shipping_point_validation BEFORE INSERT OR UPDATE ON public.shipping_dispatch_points FOR EACH ROW EXECUTE FUNCTION public.shipping_manual_guard();
CREATE TRIGGER shipping_service_validation BEFORE INSERT OR UPDATE ON public.shipping_services FOR EACH ROW EXECUTE FUNCTION public.shipping_manual_guard();
CREATE TRIGGER shipping_rate_validation BEFORE INSERT OR UPDATE ON public.shipping_manual_rates FOR EACH ROW EXECUTE FUNCTION public.shipping_manual_guard();
CREATE TRIGGER shipping_weight_validation BEFORE INSERT OR UPDATE ON public.shipping_item_weights FOR EACH ROW EXECUTE FUNCTION public.shipping_manual_guard();
CREATE FUNCTION public.shipping_carrier_lock() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN PERFORM pg_advisory_xact_lock(20261013,904); RETURN NEW; END; $$;
CREATE TRIGGER shipping_carrier_manual_lock BEFORE UPDATE ON public.shipping_carriers FOR EACH ROW EXECUTE FUNCTION public.shipping_carrier_lock();


ALTER TABLE public.shipping_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_regions ENABLE ROW LEVEL SECURITY;
CREATE POLICY shipping_policy_admin_read ON public.shipping_policy FOR SELECT TO authenticated USING(public.is_admin(auth.uid()));
CREATE POLICY shipping_policy_admin_update ON public.shipping_policy FOR UPDATE TO authenticated USING(public.is_admin(auth.uid())) WITH CHECK(public.is_admin(auth.uid()));
CREATE POLICY shipping_regions_admin ON public.shipping_regions FOR ALL TO authenticated USING(public.is_admin(auth.uid())) WITH CHECK(public.is_admin(auth.uid()));
REVOKE ALL ON public.shipping_regions,public.shipping_policy FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.shipping_regions TO authenticated;
GRANT SELECT,UPDATE ON public.shipping_policy TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.shipping_regions,public.shipping_policy TO service_role;

REVOKE ALL ON FUNCTION public.shipping_region_guard(), public.shipping_policy_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shipping_text_key(text),public.shipping_coverage_valid(jsonb),public.shipping_coverages_overlap(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.shipping_text_key(text),public.shipping_coverage_valid(jsonb),public.shipping_coverages_overlap(jsonb,jsonb) TO authenticated,service_role;

DO $access$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['shipping_dispatch_points','shipping_services','shipping_manual_rates','shipping_item_weights'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY shipping_manual_admin ON public.%I FOR ALL TO authenticated USING(public.is_admin(auth.uid())) WITH CHECK(public.is_admin(auth.uid()))',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO authenticated,service_role',t);
 END LOOP;
END; $access$;

REVOKE ALL ON FUNCTION public.shipping_manual_guard(), public.shipping_carrier_lock(), public.manual_shipping_free_available() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.manual_shipping_free_available() TO service_role;

COMMIT;
