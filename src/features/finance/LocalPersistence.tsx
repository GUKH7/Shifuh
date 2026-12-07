"use client";
import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { AdminButton } from "@/components/ui/admin-primitives";
import { getCurrentRestaurant } from "@/lib/supabase/restaurant";
import { isLocalFinance, type Closing, type LinkedOrder } from "./cycle2";
import type { Ledger } from "./ledger";
import { MONTHS, monthlyBills, type Plan, type Assumptions } from "./planning";
import { normalizeBills } from "./normalized-payload";
import type { OperationalFinance } from "./operational-types";
type Snapshot={version:1;ledger:Ledger;plan:Plan;assumptions:Record<string,Assumptions>;orders:LinkedOrder[];closings:Closing[]};
function validSnapshot(x:unknown):x is Snapshot {
  if(!x||typeof x!=="object")return false;
  const s=x as Snapshot;
  return s.version===1&&!!s.ledger&&Array.isArray(s.ledger.accounts)&&Array.isArray(s.ledger.categories)&&Array.isArray(s.ledger.movements)&&!!s.plan&&Array.isArray(s.plan.rules)&&Array.isArray(s.plan.bills)&&!!s.assumptions&&typeof s.assumptions==="object"&&Array.isArray(s.orders)&&Array.isArray(s.closings);
}
async function context(operational?:OperationalFinance){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL??"";
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!key||!(operational?process.env.NEXT_PUBLIC_FINANCE_OPERATIONAL==="1":isLocalFinance(url,window.location.hostname,process.env.NEXT_PUBLIC_FINANCE_LOCAL_DEMO)))throw new Error(operational?"Financeiro operacional desabilitado.":"Persistência desabilitada: somente Supabase local e sinalizador de demonstração explícito.");
  const client=createBrowserClient(url,key);
  const {restaurant,membership,user,error}=await getCurrentRestaurant(client);
  if(error||!user||!restaurant?.id||membership?.role!=="owner"||membership.restaurant_id!==restaurant.id)throw new Error("Proprietário não autenticado.");
  if(operational&&String(restaurant.id)!==operational.restaurantId)throw new Error("Restaurante alterado; recarregue.");
  return {client,restaurantId:String(restaurant.id)};
}
export default function LocalPersistence({state,onLoad,operational}:{state:Snapshot;onLoad:(s:Snapshot)=>void;operational?:OperationalFinance}){
  const [revision,setRevision]=useState(operational?.revision??0);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const run=async(mode:"save"|"load")=>{
    if(busy)return;
    setBusy(true);setNotice("");
    try{
      const {client,restaurantId}=await context(operational);
      if(mode==="load"){
        const {data,error}=await client.rpc("finance_local_load_normalized",{p_restaurant:restaurantId});
        if(error)throw new Error("Não foi possível carregar a revisão local.");
        if(!data){setNotice("Nenhuma revisão local encontrada.");return;}
        if(!validSnapshot(data.payload)||!Number.isSafeInteger(data.revision)||data.revision<1)throw new Error("Revisão local inválida.");
        onLoad(data.payload);setRevision(data.revision);setNotice("Revisão local carregada.");
      }else{
        const next=revision+1;
        const payload={...state,plan:{...state.plan,bills:normalizeBills((operational?.months??MONTHS).flatMap(month=>monthlyBills(state.plan,month,operational?.months??MONTHS)))}};
        const {data,error}=await client.rpc(operational?"finance_operational_save":"finance_local_save_normalized",{p_restaurant:restaurantId,p_expected:revision,p_payload:payload});
        if(error)throw new Error(operational?"Gravação rejeitada. Confira os lançamentos, a competência e os pedidos; atualize os dados se houver conflito.":"Não foi possível gravar. Se houver conflito, carregue a revisão existente antes de tentar novamente.");
        if(data!==next)throw new Error("Resposta de revisão inválida; recarregue antes de continuar.");
        setRevision(next);setNotice(operational?"Alterações gravadas.":"Revisão local gravada.");
      }
    }catch(e){setNotice(e instanceof Error?e.message:"Falha local.");}finally{setBusy(false);}
  };
  return <section className="surface-card space-y-3 rounded-2xl p-4"><h2 className="text-lg font-black">{operational?"Salvar e atualizar":"Persistência local de demonstração"}</h2><p className="text-xs text-gray-500">{operational?"Grave os lançamentos manualmente antes de sair. Atualizar recarrega a última revisão e vendas atuais; alterações não gravadas serão descartadas.":"Gravação explícita em tabelas relacionais, com validação transacional e histórico imutável. Somente localhost, API local e flag NEXT_PUBLIC_FINANCE_LOCAL_DEMO=1. Carregar substitui a simulação em memória. Não use dados reais."}</p><div className="flex flex-wrap gap-2"><AdminButton disabled={busy} onClick={()=>void run("save")}>{operational?"Salvar alterações":"Salvar revisão local"}</AdminButton><AdminButton disabled={busy} variant="secondary" onClick={()=>{if(operational){if(window.confirm("Descartar alterações não gravadas e atualizar vendas?"))window.location.reload();}else if(window.confirm("Substituir simulação atual pela revisão local?"))void run("load");}}>{operational?"Atualizar dados":"Carregar revisão local"}</AdminButton></div><p role="status" className="text-sm">Revisão {revision} · {notice}</p></section>;
}
