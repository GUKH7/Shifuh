import type { SupabaseClient } from "@supabase/supabase-js";
import { readReportRows } from "./report-pagination";
import { buildRfmProfiles, rfmBounds, type RfmOrder } from "./rfm";

// Only the authenticated restaurant, only necessary columns, no writes or service role.
export async function loadRfmProfiles(client: SupabaseClient, restaurantId: string, now: number, isCanceled?: () => boolean) {
  if (!restaurantId) throw new Error("Loja não identificada.");
  const { start, end } = rfmBounds(now);
  const rows = await readReportRows<RfmOrder>(async ({after, limit, count}) => {
    let query = client.from("orders")
      .select("id,customer_phone,status,is_test,total,created_at", count ? {count:"exact"} : {})
      .eq("restaurant_id", restaurantId).eq("status","done").eq("is_test",false)
      .gte("created_at",start).lte("created_at",end).order("id",{ascending:true}).limit(limit);
    if (after) query = query.gt("id",after);
    const {data,error,count:total} = await query;
    return {data:data as RfmOrder[] | null,error,count:total};
  }, {isCanceled});
  return buildRfmProfiles(rows, now, true);
}
