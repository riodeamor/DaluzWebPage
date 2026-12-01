import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, getServiceClient } from '@/lib/auth/helpers';
import { sanitizeProductPayload } from "@/lib/products/sanitize";
import { ProductFrontInfoError } from "@/lib/products/front-info";
import { variantShippingSpecs } from "@/lib/products/shipping-spec";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;
    const serviceClient = getServiceClient();

    const { data: product, error } = await serviceClient
      .from("products")
      .select(`
        *,
        categories:category_id (
          id,
          name,
          slug
        ),
        product_variants (
          id,
          title,
          price,
          inventory_quantity,
          option1,
          option2,
          option3,
          is_default
        )
      `)
      .eq("id", params.id)
      .single();

    if (error) {
      console.error("Error fetching product:", error);
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, product });
  } catch (error) {
    console.error("Admin products [id] GET error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const serviceClient = getServiceClient();
    const updateData = sanitizeProductPayload(body);
    const variantShipping = updateData.dimensions?.variant_shipping;
    if (variantShipping !== undefined) {
      const parsed = variantShippingSpecs.safeParse(variantShipping);
      if (!parsed.success) {
        return NextResponse.json({ error: "Revisá el peso y las medidas de las variantes." }, { status: 400 });
      }
      const ids = Object.keys(parsed.data);
      if (ids.length) {
        const { data, error } = await serviceClient.from("product_variants")
          .select("id").eq("product_id", params.id).in("id", ids);
        if (error) throw error;
        if (data.length !== ids.length) {
          return NextResponse.json({ error: "Alguna variante ya no pertenece a este producto." }, { status: 400 });
        }
      }
    }

    const save = (fields: typeof updateData) => serviceClient
      .from("products")
      .update({
        ...fields,
        updated_at: new Date().toISOString()
      })
      .eq("id", params.id)
      .select()
      .single();

    let { data: updatedProduct, error } = await save(updateData);
    let warning: string | undefined;
    if (error?.code === "PGRST204" && error.message.includes("'treasure_access_ids'") &&
        Object.prototype.hasOwnProperty.call(updateData, "treasure_access_ids")) {
      const { treasure_access_ids, ...supportedFields } = updateData;
      ({ data: updatedProduct, error } = await save(supportedFields));
      if (treasure_access_ids.length) {
        warning = "La ficha se guardó. La asignación de Tesoros todavía no está habilitada.";
      }
    }

    if (error) {
      console.error("Error updating product:", error);
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "Ya existe un producto con la misma URL o código. Revisá esos datos y volvé a guardar." },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: "No se pudo guardar el producto.", details: error.message, code: error.code },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, product: updatedProduct, warning });
  } catch (error) {
    if (error instanceof ProductFrontInfoError) {
      return NextResponse.json({ error: error.message, message: error.message }, { status: 400 });
    }
    console.error("Admin products [id] PUT error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;
    const serviceClient = getServiceClient();

    // Verify existence
    const { data: existing, error: checkError } = await serviceClient
      .from("products")
      .select("id, name")
      .eq("id", params.id)
      .single();

    if (checkError || !existing) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // Delete variants first
    const { error: variantsError } = await serviceClient
      .from("product_variants")
      .delete()
      .eq("product_id", params.id);

    if (variantsError) {
      console.error("Error deleting variants:", variantsError);
    }

    // Delete the product
    const { error: deleteError } = await serviceClient
      .from("products")
      .delete()
      .eq("id", params.id);

    if (deleteError) {
      console.error("Error deleting product:", deleteError);
      return NextResponse.json(
        { error: "Failed to delete product" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Product ${existing.name} deleted successfully`
    });
  } catch (error) {
    console.error("Admin products [id] DELETE error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
