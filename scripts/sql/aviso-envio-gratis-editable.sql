BEGIN;

-- Convertir solo los avisos activos con el texto fijo observado en producción.
WITH fixed_notices AS (
  SELECT id, row_number() OVER (ORDER BY sort_order, id) AS position
  FROM public.announcements
  WHERE is_active AND kind = 'general'
    AND message = 'Envio Gratis compras +77000'
)
UPDATE public.announcements AS notice
SET kind = CASE WHEN fixed.position = 1 THEN 'free_shipping' ELSE notice.kind END,
    message = CASE WHEN fixed.position = 1
      THEN 'Envío gratis desde {{free_shipping_threshold}} en productos después del cupón'
      ELSE notice.message END,
    is_active = fixed.position = 1
FROM fixed_notices AS fixed
WHERE notice.id = fixed.id;

COMMIT;
