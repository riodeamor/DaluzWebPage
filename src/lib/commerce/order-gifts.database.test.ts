import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("reserves only one available gift at the qualifying post-discount level", async () => {
  const db = new PGlite();
  const first = "00000000-0000-0000-0000-000000000001";
  const second = "00000000-0000-0000-0000-000000000002";
  const small = "00000000-0000-0000-0000-000000000003";
  const special = "00000000-0000-0000-0000-000000000004";

  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE TABLE public.orders (id uuid PRIMARY KEY, status text, payment_status text,
        subtotal numeric, discount_amount numeric, transfer_discount_amount numeric);
      INSERT INTO public.orders VALUES
      ('${first}', 'pending', 'awaiting_transfer', 91000, 12680, 9680),
      ('${second}', 'pending', 'awaiting_transfer', 91000, 12680, 9680);
    `);
    await db.exec(readFileSync("supabase/migrations/20261203000003_order_gifts.sql", "utf8"));
    await db.exec(`
      INSERT INTO public.order_gift_options
        (id, threshold, product_name, variety, units, length_cm, width_cm, height_cm, weight_g, is_active)
      VALUES ('${small}', 45000, 'Mini', NULL, 4, 4, 4, 4, 70, true),
        ('${special}', 88000, 'Dúo', 'Lavanda', 1, 8, 5, 4, 150, true);
    `);

    await db.exec("CREATE TABLE public.products (id uuid PRIMARY KEY)");
    await db.exec(readFileSync("supabase/migrations/20261218000000_link_benefits_to_catalog.sql", "utf8"));
    await db.query("INSERT INTO public.products VALUES ($1)", [small]);
    await db.query(
      "INSERT INTO public.order_gift_options (catalog_product_id, threshold, product_name) VALUES ($1, 88000, 'Borrador')",
      [small],
    );
    expect((await db.query("SELECT product_name FROM public.available_order_gifts()")).rows)
      .toEqual(expect.not.arrayContaining([{ product_name: "Borrador" }]));
    await expect(db.exec("INSERT INTO public.order_gift_options (threshold, product_name) VALUES (88000, 'Incompleto')"))
      .rejects.toThrow("order_gift_options_shipping_source_check");

    async function reserve(orderId: string, giftId: string) {
      const { rows } = await db.query<{ reserved: boolean }>(
        "SELECT public.reserve_order_gift($1, $2) AS reserved", [orderId, giftId],
      );
      return rows[0].reserved;
    }

    expect(await reserve(first, small)).toBe(false);
    expect(await reserve(first, special)).toBe(true);
    expect(await reserve(first, special)).toBe(true);
    expect(await reserve(second, special)).toBe(false);
    expect((await db.query("SELECT order_gift FROM public.orders WHERE id = $1", [first])).rows[0])
      .toMatchObject({ order_gift: { product: "Dúo", variety: "Lavanda", threshold: 88_000 } });
    await db.query("UPDATE public.orders SET status = 'cancelled' WHERE id = $1", [first]);
    expect(await reserve(second, special)).toBe(true);
  } finally {
    await db.close();
  }
});
