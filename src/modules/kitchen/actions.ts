"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type KdsStatus =
  | "received"
  | "preparing"
  | "ready"
  | "on_the_way"
  | "delivered"
  | "cancelled";

export async function updateOrderStatusAction(
  orderId: string,
  nextStatus: KdsStatus
) {
  const supabase = await createServerSupabaseClient();
  const now = new Date().toISOString();

  const { data: order } = await supabase
    .from("orders")
    .select("received_at")
    .eq("id", orderId)
    .single();

  const patch: Record<string, unknown> = {
    kds_status: nextStatus,
    updated_at: now,
  };

  if (nextStatus === "preparing") patch.preparing_at = now;
  if (nextStatus === "ready") {
    patch.ready_at = now;
    if (order?.received_at) {
      patch.prep_time_seconds = Math.max(
        0,
        Math.round((Date.now() - new Date(order.received_at).getTime()) / 1000)
      );
    }
  }
  if (nextStatus === "on_the_way") patch.on_the_way_at = now;
  if (nextStatus === "delivered") patch.delivered_at = now;

  const { error } = await supabase
    .from("orders")
    .update(patch)
    .eq("id", orderId);

  if (error) return { error: error.message };

  revalidatePath("/kitchen");
  revalidatePath("/orders");
  return { success: true };
}
