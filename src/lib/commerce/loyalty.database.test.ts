import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("credits each delivered paid order once and restricts each balance to its owner", async () => {
  const db = new PGlite();
  const shopper = "00000000-0000-0000-0000-000000000001";
  const otherShopper = "00000000-0000-0000-0000-000000000002";
  const redeemOrder = "00000000-0000-0000-0000-000000000004";
  const competingOrder = "00000000-0000-0000-0000-000000000005";
  const order = "00000000-0000-0000-0000-000000000003";
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE SCHEMA storage;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT current_setting('request.jwt.claim.sub', true)::uuid $$;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email_confirmed_at timestamptz);
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, avatar_url text);
      CREATE TABLE storage.objects (bucket_id text, name text);
      CREATE TABLE public.reviews (product_id uuid, user_id uuid, is_approved boolean, is_verified_purchase boolean);
      CREATE TABLE public.order_items (order_id uuid, product_id uuid, quantity integer);
      CREATE FUNCTION public.is_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE public.orders (
        id uuid PRIMARY KEY, user_id uuid, currency text, payment_status text, status text,
        subtotal numeric, discount_amount numeric, shipping_amount numeric,
        payment_method text, coupon_id uuid, transfer_discount_amount numeric
      );
      INSERT INTO auth.users VALUES ('${shopper}', now()), ('${otherShopper}', null);
      INSERT INTO public.orders VALUES ('${order}', '${shopper}', 'ARS', 'pending', 'pending', 88000, 9680, 2500, 'bank_transfer', null, 9680);
    `);
    await db.exec(readFileSync("supabase/migrations/20261203000000_purchase_loyalty_points.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261203000001_reserve_loyalty_discount.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261203000002_loyalty_missions.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261203000003_order_gifts.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261203000004_product_point_redemptions.sql", "utf8"));
    const balance = async (userId: string) => {
      await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${userId}'`);
      const { rows } = await db.query<{ balance: number }>(
        "SELECT public.purchase_loyalty_balance()::integer AS balance",
      );
      await db.exec("RESET ROLE");
      return rows[0].balance;
    };

    await db.exec("UPDATE public.orders SET payment_status = 'paid'");
    expect(await balance(shopper)).toBe(0);
    await db.exec("UPDATE public.orders SET status = 'delivered'");
    await db.exec("UPDATE public.orders SET status = 'delivered'");
    expect(await balance(shopper)).toBe(356);
    expect(await balance(otherShopper)).toBe(0);
    await db.exec(`
      INSERT INTO public.orders VALUES
      ('${redeemOrder}', '${shopper}', 'ARS', 'awaiting_transfer', 'pending', 80000, 11470, 0, 'bank_transfer', null, 8470),
      ('${competingOrder}', '${shopper}', 'ARS', 'awaiting_transfer', 'pending', 80000, 11470, 0, 'bank_transfer', null, 8470);
    `);
    async function reserve(id: string) {
      const { rows } = await db.query<{ reserved: boolean }>(
        "SELECT public.reserve_loyalty_discount($1, $2, 300) AS reserved", [id, shopper],
      );
      return rows[0].reserved;
    }
    expect(await reserve(redeemOrder)).toBe(true);
    expect(await reserve(redeemOrder)).toBe(true);
    expect(await balance(shopper)).toBe(56);
    expect(await reserve(competingOrder)).toBe(false);
    await db.query("UPDATE public.orders SET status = 'cancelled' WHERE id = $1", [redeemOrder]);
    expect(await balance(shopper)).toBe(356);
    await db.exec("UPDATE public.orders SET payment_status = 'refunded', status = 'refunded'");
    expect(await balance(shopper)).toBe(0);

    async function mission(userId: string, key: string, points: number) {
      const { rows } = await db.query<{ awarded: number }>(
        "SELECT public.claim_loyalty_mission($1, $2, $3) AS awarded", [userId, key, points],
      );
      return rows[0].awarded;
    }
    expect(await mission(otherShopper, "verified_email", 20)).toBe(0);
    expect(await mission(shopper, "verified_email", 20)).toBe(20);
    expect(await mission(shopper, "verified_email", 20)).toBe(0);
    expect(await mission(shopper, "profile_photo", 80)).toBe(0);
    await db.exec(`
      INSERT INTO public.profiles VALUES ('${shopper}', 'https://store.invalid/storage/v1/object/public/avatars/${shopper}/avatar.png');
      INSERT INTO storage.objects VALUES ('avatars', '${shopper}/avatar.png');
      INSERT INTO public.reviews VALUES ('${order}', '${shopper}', true, false);
      INSERT INTO public.order_items VALUES ('${order}', '${order}', 1);
    `);
    expect(await mission(shopper, "profile_photo", 80)).toBe(80);
    expect(await mission(shopper, "purchase_review", 30)).toBe(0);
    await db.query("UPDATE public.orders SET payment_status = 'paid', status = 'delivered' WHERE id = $1", [order]);
    await db.exec(`
      GRANT SELECT, UPDATE ON public.reviews TO authenticated;
      SET ROLE authenticated;
      UPDATE public.reviews SET is_approved = true;
      RESET ROLE;
    `);
    expect(await mission(shopper, "purchase_review", 30)).toBe(0);
    await db.exec("UPDATE public.reviews SET is_approved = true");
    expect(await mission(shopper, "purchase_review", 30)).toBe(30);
    expect(await mission(shopper, "purchase_review", 30)).toBe(0);
    expect(await balance(shopper)).toBe(486);

    const reward = "00000000-0000-0000-0000-000000000006";
    const gift = "00000000-0000-0000-0000-000000000007";
    await db.exec(`
      INSERT INTO public.order_gift_options
        (id, threshold, points_cost, product_name, units, length_cm, width_cm, height_cm, weight_g, is_active)
      VALUES ('${reward}', NULL, 1100, 'Óleo', 1, 4, 4, 4, 70, true),
        ('${gift}', 88000, NULL, 'Dúo', 1, 4, 4, 4, 70, true);
      UPDATE public.orders SET status = 'pending', payment_status = 'awaiting_transfer',
        subtotal = 91000, discount_amount = 12680, transfer_discount_amount = 9680 WHERE id = '${competingOrder}';
      UPDATE public.purchase_loyalty_points SET points = 1100 WHERE order_id = '${order}';
    `);
    await db.query("SELECT public.reserve_order_gift($1, $2)", [competingOrder, gift]);
    const reserveProduct = async (buyer: string) =>
      (await db.query<{ reserved: boolean }>(
        "SELECT public.reserve_point_reward($1, $2, $3) AS reserved", [competingOrder, buyer, reward],
      )).rows[0].reserved;
    expect(await reserveProduct(otherShopper)).toBe(false);
    expect(await reserveProduct(shopper)).toBe(true);
    expect(await reserveProduct(shopper)).toBe(true);
    expect((await db.query("SELECT order_gift, point_reward FROM public.orders WHERE id = $1", [competingOrder])).rows[0])
      .toMatchObject({ order_gift: { product: "Dúo" }, point_reward: { product: "Óleo", points: 1100 } });
    expect(await balance(shopper)).toBe(130);
    await db.query("UPDATE public.orders SET status = 'cancelled' WHERE id = $1", [competingOrder]);
    expect(await balance(shopper)).toBe(1230);

    await db.exec(`
      CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean,
        file_size_limit integer, allowed_mime_types text[]);
      CREATE TABLE public.products (id uuid PRIMARY KEY);
      INSERT INTO public.products VALUES ('${order}');
      ALTER TABLE public.reviews ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid();
    `);
    await db.exec(readFileSync("supabase/migrations/20261203000005_loyalty_media_missions.sql", "utf8"));
    const story = "00000000-0000-0000-0000-000000000008";
    const photo = "00000000-0000-0000-0000-000000000009";
    await db.exec(`
      INSERT INTO public.loyalty_media_submissions
        (id, user_id, product_id, order_id, mission, instagram_handle, points)
        VALUES ('${story}', '${shopper}', '${order}', '${order}', 'product_story', 'da.luz', 60);
      INSERT INTO public.loyalty_media_submissions
        (id, user_id, product_id, order_id, review_id, mission, image_path, points)
        SELECT '${photo}', '${shopper}', '${order}', '${order}', id, 'review_photo', 'private/example', 40
        FROM public.reviews;
    `);
    const moderate = async (id: string) => (await db.query<{ result: boolean }>(
      "SELECT public.moderate_loyalty_media($1, true) AS result", [id],
    )).rows[0].result;
    await db.exec("UPDATE public.reviews SET is_approved = false");
    expect(await moderate(photo)).toBe(false);
    expect(await moderate(story)).toBe(true);
    expect(await moderate(story)).toBe(false);
    await db.exec("UPDATE public.reviews SET is_approved = true");
    expect(await moderate(photo)).toBe(true);
    expect(await balance(shopper)).toBe(1330);
    await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${shopper}'`);
    await expect(db.query("SELECT image_path FROM public.loyalty_media_submissions")).rejects.toThrow(/permission denied/);
    await db.exec("RESET ROLE");

    await db.exec(`
      ALTER TABLE public.orders ADD COLUMN checkout_ready boolean DEFAULT false,
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN total_amount numeric NOT NULL DEFAULT 0;
      CREATE TABLE public.payment_effects (order_id uuid, kind text);
      CREATE FUNCTION public.confirm_order_payment_once(uuid, jsonb, jsonb) RETURNS boolean
        LANGUAGE sql AS $$ SELECT false $$;
      GRANT EXECUTE ON FUNCTION public.confirm_order_payment_once(uuid, jsonb, jsonb) TO service_role;
    `);
    await db.exec(readFileSync("supabase/migrations/20261204000000_standalone_point_redemptions.sql", "utf8"));
    const nextReward = "00000000-0000-0000-0000-000000000010";
    const outbound = "00000000-0000-0000-0000-000000000011";
    await db.exec(`
      UPDATE public.purchase_loyalty_points SET points = 3800 WHERE order_id = '${order}';
      INSERT INTO public.order_gift_options
        (id, points_cost, product_name, units, length_cm, width_cm, height_cm, weight_g, is_active)
      VALUES ('${nextReward}', 1600, 'Sérum', 1, 4, 4, 4, 70, true);
      INSERT INTO public.orders
        (id, user_id, currency, payment_status, status, subtotal, discount_amount, shipping_amount,
          payment_method, transfer_discount_amount, total_amount, checkout_ready)
      VALUES ('${outbound}', '${shopper}', 'ARS', 'awaiting_transfer', 'pending', 0, 0, 3500,
        'bank_transfer', 0, 3500, true);
    `);
    const bookOnly = async (items: string[]) => (await db.query<{ reserved: boolean }>(
      "SELECT public.reserve_standalone_rewards($1, $2, $3::uuid[]) AS reserved", [outbound, shopper, items],
    )).rows[0].reserved;
    expect(await bookOnly([reward, reward])).toBe(false);
    expect(await bookOnly([reward, nextReward])).toBe(true);
    expect(await bookOnly([nextReward, reward])).toBe(true);
    // 3800 by purchase + 230 mission points, minus 1100 + 1600 + 200 preparation.
    expect(await balance(shopper)).toBe(1130);
    expect((await db.query("SELECT id FROM public.available_point_rewards()")).rows).toEqual([]);
    const confirm = async () => (await db.query<{ paid: boolean }>(
      "SELECT public.confirm_order_payment_once(id, to_jsonb(orders), '{}'::jsonb) AS paid FROM public.orders WHERE id = $1",
      [outbound],
    )).rows[0].paid;
    expect(await confirm()).toBe(true);
    expect(await confirm()).toBe(false);
    expect((await db.query("SELECT kind FROM public.payment_effects WHERE order_id = $1", [outbound])).rows)
      .toEqual([{ kind: "order_confirmation" }]);
    await db.query("UPDATE public.orders SET status = 'cancelled' WHERE id = $1", [outbound]);
    expect(await balance(shopper)).toBe(4030);
  } finally {
    await db.close();
  }
});
