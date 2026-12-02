BEGIN;

LOCK TABLE public.shipping_dispatch_points IN SHARE ROW EXCLUSIVE MODE;

UPDATE public.shipping_dispatch_points
SET address = 'Av. San Martín 4444', postal_code = '5111',
    version = version + 1, updated_at = now()
WHERE lower(trim(name)) = 'río ceballos'
  AND lower(trim(city)) = 'río ceballos'
  AND NOT is_active AND address IS NULL AND postal_code IS NULL;

INSERT INTO public.shipping_dispatch_points (name, province, city, address, postal_code, is_active)
SELECT candidate.name, 'Córdoba', candidate.city, candidate.address, candidate.postal_code, false
FROM (VALUES
  ('Correo Argentino · Río Ceballos', 'Río Ceballos', 'Av. San Martín 4444', '5111'),
  ('Andreani · Villa Allende', 'Villa Allende', 'Av. Goycoechea 1535', '5105'),
  ('OCA · Córdoba Capital', 'Córdoba Capital', 'La Rioja 1142', '5000')
) AS candidate(name, city, address, postal_code)
WHERE NOT EXISTS (
  SELECT 1 FROM public.shipping_dispatch_points AS existing
  WHERE lower(trim(existing.name)) = lower(candidate.name)
     OR (candidate.postal_code = '5111' AND lower(trim(existing.name)) = 'río ceballos' AND lower(trim(existing.city)) = 'río ceballos')
     OR (lower(trim(existing.city)) = lower(candidate.city)
         AND lower(trim(existing.address)) = lower(candidate.address))
);

COMMIT;
