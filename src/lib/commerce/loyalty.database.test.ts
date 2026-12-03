import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("credits each delivered paid order once and restricts each balance to its owner", async () => {
  const db = new PGlite();
  const shopper = "00000000-0000-0000-0000-000000000001";
  const otherShopper = "00000000-0000-0000-0000-000000000002";
  const order = "00000000-0000-0000-0000-000000000003";
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT current_setting('request.jwt.claim.sub', true)::uuid $$;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE TABLE public.orders (
        id uuid PRIMARY KEY, user_id uuid, currency text, payment_status text, status text,
        subtotal numeric, discount_amount numeric, shipping_amount numeric
      );
      INSERT INTO auth.users VALUES ('${shopper}'), ('${otherShopper}');
      INSERT INTO public.orders VALUES ('${order}', '${shopper}', 'ARS', 'pending', 'pending', 88000, 9680, 2500);
    `);
    await db.exec(readFileSync("supabase/migrations/20261203000000_purchase_loyalty_points.sql", "utf8"));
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
    await db.exec("UPDATE public.orders SET payment_status = 'refunded', status = 'refunded'");
    expect(await balance(shopper)).toBe(0);
  } finally {
    await db.close();
  }
});
