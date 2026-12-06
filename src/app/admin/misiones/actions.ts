"use server";

import { requireAdmin, getServiceClient } from "@/lib/auth/helpers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

export async function moderateMission(form: FormData) {
  const auth = await requireAdmin();
  if (!auth.ok) redirect("/login");
  const id = z.string().uuid().safeParse(form.get("id"));
  const approve = form.get("decision");
  if (!id.success || (approve !== "yes" && approve !== "no")) return;
  const { data, error } = await getServiceClient().rpc("moderate_loyalty_media", { p_id: id.data, p_approve: approve === "yes" });
  if (error || !data) redirect("/admin/misiones?error=review");
  revalidatePath("/admin/misiones");
}
