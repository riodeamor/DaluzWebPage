// Generates a reviewable one-shot patch. It never connects to any database.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const cat = JSON.parse(read('.local-verification/supabase-real-catalog-2026-10-13.json'));
const quote = s => "'" + s.replace(/'/g,"''") + "'";
const md5 = s => crypto.createHash('md5').update(s.replace(/\r\n/g,'\n')).digest('hex');
let commerce = read('supabase/migrations/20261002000000_dynamic_commerce.sql');
commerce = commerce.replace(/^BEGIN;\s*/, '').replace(/\s*COMMIT;\s*$/, '');
commerce = commerce.replace(/-- No se inventan tarifas:[\s\S]*?ON CONFLICT \(region_key\) DO NOTHING;\s*/, '');
commerce = commerce.replace(/ALTER TABLE public\.shipping_zones[\s\S]*?(?=CREATE TABLE IF NOT EXISTS public\.coupons)/, '');
commerce = commerce.replace(/CREATE TABLE IF NOT EXISTS public\.announcements[\s\S]*?(?=ALTER TABLE public\.orders)/, '');
commerce = commerce.replace(/ALTER TABLE public\.announcements ENABLE ROW LEVEL SECURITY;\n/, '');
commerce = commerce.replace(/DROP POLICY IF EXISTS announcements_admin[\s\S]*?CREATE POLICY announcements_public[^\n]*\n/, '');
commerce = commerce.replace('GRANT ALL ON public.coupons, public.announcements TO authenticated, service_role;\nGRANT SELECT ON public.announcements TO anon;', 'REVOKE ALL ON public.coupons, public.coupon_redemptions FROM PUBLIC, anon, authenticated;\nGRANT SELECT, INSERT, UPDATE, DELETE ON public.coupons TO authenticated, service_role;');
commerce = commerce.replace('GRANT ALL ON public.coupon_redemptions TO service_role;', 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.coupon_redemptions TO service_role;');
commerce = commerce.replace(/^DROP (?:TRIGGER|POLICY) IF EXISTS [^\n]*\n/gm, '');
let outbox = read('supabase/migrations/20260928000000_payment_effects_outbox.sql');
const fresh = s => s.replace(/CREATE OR REPLACE FUNCTION/g,'CREATE FUNCTION').replace(/(CREATE TABLE|CREATE INDEX|CREATE UNIQUE INDEX|ADD COLUMN) IF NOT EXISTS/g,'$1').replace(/SET search_path = public AS/g,'SET search_path = public, pg_temp AS');
commerce = fresh(commerce); outbox = fresh(outbox);
commerce += '\nREVOKE ALL ON FUNCTION public.ensure_order_coupon_reserved() FROM PUBLIC, anon, authenticated;\n';
commerce += '\nALTER TABLE public.orders ADD COLUMN shipping_region_name text;\n';
const shipping = read('scripts/sql/envios-configurables-propuesta-2026-10-13.sql').replace(/^BEGIN;\s*/m,'').replace(/\s*COMMIT;\s*$/,'');
if (/announcements|INSERT INTO public.shipping_zones|DROP |OR REPLACE|(?:CREATE TABLE|CREATE INDEX|CREATE UNIQUE INDEX|ADD COLUMN) IF NOT EXISTS/.test(commerce+outbox)) throw new Error('Unexpected mutation in generated body');
const columns = ['coupon_id','coupon_code','coupon_discount_amount','transfer_discount_amount','shipping_zone_key','shipping_carrier_name','checkout_request_id','checkout_ready','checkout_fingerprint','shipping_region_name'].map(n=>['orders',n]);
const triggerValues = cat.triggers.map(t=>`(${quote(t.table_name)},${quote(t.tgname)},${quote(t.definition)})`).join(',\n');
const helperDefs = [...new Set(cat.triggers.map(t=>t.function_definition).concat(cat.functions.map(f=>f.definition || f.function_definition)).filter(Boolean))];
// Function identities are explicit; all four trigger helpers and is_admin are preserved.
const helpers = helperDefs.map(def=>{const name=def.match(/FUNCTION public\.([a-z_]+)\(/)[1]; return `(${quote(name==='is_admin'?'public.is_admin(uuid)':`public.${name}()` )},${quote(md5(def))})`;}).join(',\n');
const preflight = `-- LOCAL PROPOSAL ONLY. No authorization to apply to production.
-- One-shot migration: existing target objects cause an atomic abort, never a replacement.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.orders, public.order_items, public.products, public.shipping_zones IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('payment_effects','coupons','coupon_redemptions')) THEN
    RAISE EXCEPTION 'Repair target table already exists; compare catalog, do not overwrite';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('confirm_order_payment_once','claim_payment_effect','prepare_payment_email','begin_payment_email_send','finish_payment_effect','coupon_available','reserve_order_coupon','ensure_order_coupon_reserved')) THEN
    RAISE EXCEPTION 'Repair target function already exists; compare catalog, do not overwrite';
  END IF;
  IF EXISTS(SELECT 1 FROM information_schema.columns c JOIN (VALUES ${columns.map(([t,n])=>`(${quote(t)},${quote(n)})`).join(',')}) AS wanted(t,n) ON c.table_name=wanted.t AND c.column_name=wanted.n WHERE c.table_schema='public') THEN
    RAISE EXCEPTION 'Repair target column already exists; compare catalog, do not overwrite';
  END IF;
  IF EXISTS(SELECT 1 FROM (VALUES
${triggerValues}
  ) AS expected(t,n,definition) LEFT JOIN pg_trigger tr ON tr.tgrelid=to_regclass('public.'||expected.t) AND tr.tgname=expected.n
  WHERE tr.oid IS NULL OR pg_get_triggerdef(tr.oid) IS DISTINCT FROM expected.definition OR tr.tgenabled <> 'O') THEN
    RAISE EXCEPTION 'A published trigger changed or is disabled; stop for review';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('public.orders'::regclass,'public.products'::regclass,'public.shipping_zones'::regclass,'public.order_items'::regclass,'public.stock_movements'::regclass)) <> 6 THEN
    RAISE EXCEPTION 'Unexpected trigger; check for inventory duplication before repair';
  END IF;
  IF EXISTS(SELECT 1 FROM (VALUES
${helpers}
  ) AS expected(signature,hash) WHERE to_regprocedure(expected.signature) IS NULL OR md5(replace(pg_get_functiondef(to_regprocedure(expected.signature)),chr(13),'')) IS DISTINCT FROM expected.hash) THEN
    RAISE EXCEPTION 'A published helper changed; stop for review';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.orders'::regclass AND conname='orders_status_check' AND pg_get_constraintdef(oid)=${quote(cat.constraints.find(c=>c.conname==='orders_status_check').definition)})
     OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.orders'::regclass AND conname='orders_payment_status_check' AND pg_get_constraintdef(oid)=${quote(cat.constraints.find(c=>c.conname==='orders_payment_status_check').definition)}) THEN
    RAISE EXCEPTION 'Order state constraints changed; stop for review';
  END IF;
END;
$guard$;
-- No legacy seeds/backfill/configuration writes or modifications to published policies/helpers/triggers.
`;
const manual = read('scripts/sql/envios-manuales-ampliacion-2026-10-13.sql').replace(/^BEGIN;\s*/m,'').replace(/\s*COMMIT;\s*$/,'');
const output = preflight+outbox+'\n'+commerce+'\n'+shipping+'\n'+manual+'\nCOMMIT;\n';
const dest=path.join(root,'scripts/sql/reconciliacion-supabase-acotada-2026-10-13.sql');
fs.writeFileSync(dest,output);
console.log('Generated '+path.relative(root,dest)+' ('+output.split('\n').length+' lines)');
