import type { Ledger } from "./ledger";
import type { Plan, Assumptions } from "./planning";
import type { Closing, LinkedOrder } from "./cycle2";
export type FinanceSnapshot={version:1;ledger:Ledger;plan:Plan;assumptions:Record<string,Assumptions>;orders:LinkedOrder[];closings:Closing[]};
export type OrderReference={id:string;gross:number;day:string};
export type MonthSales={cents:number;count:number;orders:OrderReference[]};
export type OperationalFinance={restaurantId:string;start:string;end:string;today:string;months:string[];sales:Record<string,MonthSales>;revision:number;snapshot:FinanceSnapshot|null};
export const emptyLedger=():Ledger=>({accounts:[],categories:[{id:"sales",name:"Vendas recebidas",kind:"income"},{id:"other",name:"Outras receitas",kind:"income"},{id:"supplies",name:"Insumos",kind:"expense"},{id:"fees",name:"Taxas",kind:"expense"}],movements:[]});
export function validSnapshot(x:unknown):x is FinanceSnapshot {
  if(!x||typeof x!=="object")return false;
  const s=x as FinanceSnapshot;
  return s.version===1&&!!s.ledger&&Array.isArray(s.ledger.accounts)&&Array.isArray(s.ledger.categories)&&Array.isArray(s.ledger.movements)&&!!s.plan&&Array.isArray(s.plan.rules)&&Array.isArray(s.plan.bills)&&!!s.assumptions&&typeof s.assumptions==="object"&&Array.isArray(s.orders)&&Array.isArray(s.closings);
}
