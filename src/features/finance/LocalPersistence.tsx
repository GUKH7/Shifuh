"use client";
import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { AdminButton } from "@/components/ui/admin-primitives";
import { getCurrentRestaurant } from "@/lib/supabase/restaurant";
import { isLocalFinance, type Closing, type LinkedOrder } from "./cycle2";
import type { Ledger } from "./ledger";
import type { Plan, Assumptions } from "./planning";
type Snapshot={version:1;ledger:Ledger;plan:Plan;assumptions:Record<string,Assumptions>;orders:LinkedOrder[];closings:Closing[]};
function validSnapshot(x:unknown):x is Snapshot {
  if(!x||typeof x!=="object")return false;
  const s=x as Snapshot;
  return s.version===1&&!!s.ledger&&Array.isArray(s.ledger.accounts)&&Array.isArray(s.ledger.categories)&&Array.isArray(s.ledger.movements)&&!!s.plan&&Array.isArray(s.plan.rules)&&Array.isArray(s.plan.bills)&&!!s.assumptions&&typeof s.assumptions==="object"&&Array.isArray(s.orders)&&Array.isArray(s.closings);
}
async function context(){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL??"";
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!key||!isLocalFinance(url,window.location.hostname,process.env.NEXT_PUBLIC_FINANCE_LOCAL_DEMO))throw new Error("Persistência desabilitada: somente Supabase local e sinalizador de demonstração explícito.");
  const client=createBrowserClient(url,key);
  const {restaurant,membership,user,error}=await getCurrentRestaurant(client);
  if(error||!user||!restaurant?.id||membership?.role!=="owner"||membership.restaurant_id!==restaurant.id)throw new Error("Proprietário local não autenticado.");
  return {client,restaurantId:String(restaurant.id)};
}
export default function LocalPersistence({state,onLoad}:{state:Snapshot;onLoad:(s:Snapshot)=>void}){
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const run=async(mode:"save"|"load")=>{
    if(busy)return;
    setBusy(true);setNotice("");
    try{
      const {client,restaurantId}=await context();
      if(mode==="load"){
        const {data,error}=await client.from("finance_local_snapshots").select("revision,payload").eq("restaurant_id",restaurantId).order("revision",{ascending:false}).limit(1).maybeSingle();
        if(error)throw new Error("Não foi possível carregar a revisão local.");
        if(!data){setNotice("Nenhuma revisão local encontrada.");return;}
        if(!validSnapshot(data.payload)||!Number.isSafeInteger(data.revision)||data.revision<1)throw new Error("Revisão local inválida.");
        onLoad(data.payload);setRevision(data.revision);setNotice("Revisão local carregada.");
      }else{
        const next=revision+1;
        const {error}=await client.from("finance_local_snapshots").insert({restaurant_id:restaurantId,revision:next,payload:state});
        if(error)throw new Error("Não foi possível gravar. Se houver conflito, carregue a revisão existente antes de tentar novamente.");
        setRevision(next);setNotice("Revisão local gravada.");
      }
    }catch(e){setNotice(e instanceof Error?e.message:"Falha local.");}finally{setBusy(false);}
  };
  return <section className="surface-card space-y-3 rounded-2xl p-4"><h2 className="text-lg font-black">Persistência local de demonstração</h2><p className="text-xs text-gray-500">Gravação explícita de revisões imutáveis. Somente localhost, API local e flag NEXT_PUBLIC_FINANCE_LOCAL_DEMO=1. Carregar substitui a simulação em memória. Não use dados reais.</p><div className="flex flex-wrap gap-2"><AdminButton disabled={busy} onClick={()=>void run("save")}>Salvar revisão local</AdminButton><AdminButton disabled={busy} variant="secondary" onClick={()=>{if(window.confirm("Substituir simulação atual pela revisão local?"))void run("load");}}>Carregar revisão local</AdminButton></div><p role="status" className="text-sm">Revisão {revision} · {notice}</p></section>;
}
