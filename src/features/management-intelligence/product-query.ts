import type { SupabaseClient } from "@supabase/supabase-js";
import type { CommercialInput } from "../commercial-actions/rules";
import { readReportRows } from "./report-pagination";
import { analyzeProducts, productBounds, type ProductOrder } from "./product-intelligence";

export async function loadProductAnalysis(client:SupabaseClient, restaurantId:string, input:CommercialInput, now:number, catalogComplete:boolean) {
  if(!restaurantId) throw new Error("Loja não identificada.");
  const bounds=productBounds(now);
  const rows=await readReportRows<ProductOrder>(async ({after,limit,count})=>{
    let query=client.from("orders").select("id,status,is_test,created_at,order_items(product_name,quantity)",count?{count:"exact"}:{})
      .eq("restaurant_id",restaurantId).eq("status","done").eq("is_test",false)
      .gte("created_at",bounds.start).lt("created_at",bounds.end).order("id",{ascending:true}).limit(limit);
    if(after) query=query.gt("id",after);
    const {data,error,count:total}=await query;
    return {data:data as ProductOrder[]|null,error,count:total};
  },{maxRows:15000});
  return analyzeProducts(rows,input,now,true,catalogComplete);
}
