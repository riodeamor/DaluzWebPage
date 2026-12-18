ALTER TABLE public.order_gift_options
  ADD COLUMN catalog_product_id uuid REFERENCES public.products(id) ON DELETE RESTRICT,
  ALTER COLUMN weight_g DROP NOT NULL,
  ALTER COLUMN length_cm DROP NOT NULL,
  ALTER COLUMN width_cm DROP NOT NULL,
  ALTER COLUMN height_cm DROP NOT NULL,
  ADD CONSTRAINT order_gift_options_shipping_source_check CHECK (
    catalog_product_id IS NOT NULL OR
    (weight_g IS NOT NULL AND length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL)
  );

CREATE INDEX order_gift_options_catalog_product_idx
  ON public.order_gift_options (catalog_product_id) WHERE catalog_product_id IS NOT NULL;
