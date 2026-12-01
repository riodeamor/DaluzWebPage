-- Run only in the isolated Supabase test project pdxgpfnxsewulpieqdrf.
INSERT INTO public.products (
  id, name, slug, price, currency, inventory_quantity, status, dimensions
)
VALUES (
  'f875168a-af66-4730-a72d-26cbefc3c092',
  'Producto ficticio · piloto de bultos', 'producto-ficticio-piloto-de-bultos',
  1000, 'ARS', 10, 'active',
  '{"length_cm":8,"width_cm":8,"height_cm":8,"shipping_weights":{"content_g":100,"container_g":25}}'::jsonb
)
ON CONFLICT (id) DO NOTHING;
