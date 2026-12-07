"use client";
import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { getCurrentRestaurant } from "@/lib/supabase/restaurant";
import { AdminPageShell, AdminButton } from "@/components/ui/admin-primitives";
import FinanceWorkspace from "./FinanceWorkspace";
import { isLocalFinance } from "./cycle2";
import { realMonths, lastDay, sourceSales } from "./operational-period";
import { validSnapshot, type OperationalFinance, type MonthSales, type OrderReference } from "./operational-types";
type State={mode:"loading"|"disabled"|"demo"}|{mode:"operational";config:OperationalFinance};
export default function FinanceEntry(){
  const [state,setState]=useState<State>({mode:"loading"});
  useEffect(()=>{
    let active=true;
    async function load(){
      const url=process.env.NEXT_PUBLIC_SUPABASE_URL??"",key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      const demo=isLocalFinance(url,window.location.hostname,process.env.NEXT_PUBLIC_FINANCE_LOCAL_DEMO);
      if(demo&&new URLSearchParams(window.location.search).get("mode")!=="operational"){if(active)setState({mode:"demo"});return;}
      if(process.env.NEXT_PUBLIC_FINANCE_OPERATIONAL!=="1"||!key||!url){if(active)setState({mode:"disabled"});return;}
      try{
        const client=createBrowserClient(url,key);
        const {restaurant,membership,user,error}=await getCurrentRestaurant(client);
        if(error||!user||!restaurant?.id||membership?.role!=="owner"||membership.restaurant_id!==restaurant.id)throw Error("Proprietário não autorizado.");
        const id=String(restaurant.id);
        const result=await client.rpc("finance_operational_context",{p_restaurant:id});
        if(result.error||!result.data)throw Error("Financeiro não habilitado.");
        const d=result.data;
        const months=realMonths(d.startMonth,d.today);
        const sales:Record<string,MonthSales>={};
        for(const month of months){
          const raw=d.sales?.[month];
          const total=sourceSales(raw);
          if(!Array.isArray(raw.orders)||raw.orders.length>100)throw Error("Pedidos indisponíveis.");
          const orders:OrderReference[]=raw.orders.map((o:OrderReference)=>{
            if(typeof o.id!=="string"||!Number.isSafeInteger(o.gross)||o.gross<=0||o.gross>100000000||typeof o.day!=="string"||!o.day.startsWith(month+"-"))throw Error("Pedido inválido.");
            return {id:o.id,gross:o.gross,day:o.day};
          });
          sales[month]={...total,orders};
        }
        const saved=d.saved;
        if(saved!==null&&(!saved||!validSnapshot(saved.payload)||!Number.isSafeInteger(saved.revision)||saved.revision<1))throw Error("Revisão inválida.");
        if(active)setState({mode:"operational",config:{restaurantId:id,start:months[0]+"-01",end:lastDay(months[months.length-1]),today:d.today,months,sales,revision:saved?.revision??0,snapshot:saved?.payload??null}});
      }catch{if(active)setState({mode:"disabled"});}
    }
    void load();
    return()=>{active=false;};
  },[]);
  if(state.mode==="demo")return <FinanceWorkspace/>;
  if(state.mode==="operational")return <FinanceWorkspace operational={state.config}/>;
  return <AdminPageShell><section className="surface-card rounded-2xl p-5 space-y-3"><h1 className="text-xl font-black">Financeiro</h1><p role="status">{state.mode==="loading"?"Verificando acesso ao Financeiro…":"Financeiro indisponível para esta loja. A ativação individual e o acesso de proprietário são obrigatórios."}</p>{state.mode==="disabled"&&<AdminButton variant="secondary" onClick={()=>window.location.reload()}>Verificar novamente</AdminButton>}</section></AdminPageShell>;
}
