export type Direction = "income" | "expense";
export type SettlementBill = {id:string; kind:Direction; categoryId:string; description:string; actual:number|null; settled:boolean; paid?:number; locked?:boolean};
export type SettlementMovement = {id:string; date:string; accountId:string; categoryId:string; kind:Direction; cents:number; description:string; billId?:string; reversalOf?:string};
export type LinkedOrder = {id:string; month:string; gross:number; fees:number; net:number; dueDay:number};
export type Closing = {month:string; revenue:number; expenses:number; fees:number; result:number; margin:number|null; budgetRevenue:number; budgetExpense:number; budgetResult:number};
const validMoney=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=100_000_000;
export const outstanding=(b:SettlementBill, estimate=0)=>Math.max(0,(b.actual??estimate)-(b.paid??(b.settled?(b.actual??0):0)));
export function partialSettlement<T extends SettlementBill>(bill:T, amount:number, id:string, accountId:string, date:string) {
  if(bill.actual===null||bill.settled||!validMoney(amount)||amount===0||amount>outstanding(bill)||!accountId||!id) throw new Error("Valor excede o saldo pendente ou conta inválida.");
  const paid=(bill.paid??0)+amount;
  return {bill:{...bill,paid,settled:paid===bill.actual},movement:{id,date,accountId,categoryId:bill.categoryId,kind:bill.kind,cents:amount,description:bill.description,billId:bill.id} satisfies SettlementMovement};
}
export function reversal<T extends SettlementBill>(bill:T, original:SettlementMovement, movements:readonly SettlementMovement[], id:string,date:string) {
  if(original.billId!==bill.id||original.reversalOf||!movements.some(m=>m.id===original.id)||movements.some(m=>m.reversalOf===original.id)||!validMoney(original.cents)||original.cents===0||original.cents>(bill.paid??0)||date<original.date||!id) throw new Error("Estorno inválido ou já registrado.");
  const paid=(bill.paid??0)-original.cents;
  return {bill:{...bill,paid,settled:paid===bill.actual},movement:{...original,id,date,reversalOf:original.id,description:"Estorno: "+original.description.slice(0,110)}};
}
export function linkedOrder(orders:readonly LinkedOrder[],input:Omit<LinkedOrder,"net">,months:readonly string[]=["2026-12","2027-01","2027-02"]):LinkedOrder {
  if(!/^[a-zA-Z0-9_-]{1,36}$/.test(input.id)||orders.some(o=>o.id===input.id)||!months.includes(input.month)||!validMoney(input.gross)||input.gross===0||!validMoney(input.fees)||input.fees>=input.gross||!Number.isInteger(input.dueDay)||input.dueDay<1||input.dueDay>31) throw new Error("Pedido fictício inválido ou já vinculado.");
  return {...input,net:input.gross-input.fees};
}
export function monthlyClosing(month:string,bills:readonly (SettlementBill&{estimate:number})[],orders:readonly LinkedOrder[],a:{salesToDate:number;budgetRevenue:number;elapsedDays:number;operatingDays:number},complete:boolean):Closing {
  if(!complete||!validMoney(a.salesToDate)||!validMoney(a.budgetRevenue)||!Number.isInteger(a.operatingDays)||a.operatingDays<1||a.operatingDays>31||a.elapsedDays!==a.operatingDays||bills.some(b=>b.kind==="expense"&&b.actual===null)) throw new Error("Confirme as despesas e conclua todos os dias de funcionamento antes de fechar.");
  const linked=orders.filter(o=>o.month===month);
  if(linked.reduce((s,o)=>s+o.gross,0)>a.salesToDate) throw new Error("Faturamento bruto deve incluir os pedidos vinculados.");
  const expenses=bills.filter(b=>b.kind==="expense").reduce((s,b)=>s+(b.actual??0),0);
  const budgetExpense=bills.filter(b=>b.kind==="expense").reduce((s,b)=>s+b.estimate,0);
  const result=a.salesToDate-expenses;
  return {month,revenue:a.salesToDate,expenses,fees:linked.reduce((s,o)=>s+o.fees,0),result,margin:a.salesToDate?result/a.salesToDate*100:null,budgetRevenue:a.budgetRevenue,budgetExpense,budgetResult:a.budgetRevenue-budgetExpense};
}
export function isLocalFinance(api:string,host:string,enabled:string|undefined) {
  return enabled==="1"&&["localhost","127.0.0.1"].includes(host)&&["http://127.0.0.1:54321","http://localhost:54321"].includes(api);
}
