"use client";

import { useMemo, useState, type FormEvent } from "react";
import { AdminButton, AdminInput, AdminSelect } from "@/components/ui/admin-primitives";
import { addMovement, parseCents, type Ledger } from "./ledger";
import { addRule, confirmBill, demoPlan, dueDate, monthlyBills, MONTHS, projectMonth, saveBill, type Assumptions, type Bill, type Direction, type Nature } from "./planning";

import { linkedOrder, monthlyClosing, outstanding, partialSettlement, reversal, type LinkedOrder, type Closing } from "./cycle2";
import LocalPersistence from "./LocalPersistence";
import FinancialIntelligencePanel from "./FinancialIntelligencePanel";
import { type OperationalFinance } from "./operational-types";
import { canCloseMonth } from "./operational-period";

const money = (cents:number|null) => cents===null?"—":(cents/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const amountText=(cents:number)=> (cents/100).toFixed(2).replace(".",",");
const monthLabel=(m:string)=>m.split("-").reverse().join("/");
const natureLabel:Record<Nature,string>={fixed:"Fixa",variable:"Variável",occasional:"Eventual"};
const initial=(month:string):Assumptions=>({budgetRevenue:6000000,salesToDate:month==="2026-12"?4000000:0,elapsedDays:month==="2026-12"?20:0,operatingDays:Math.min(26,Number(dueDate(month,31).slice(-2))),targetMargin:20,ticketCents:3500});

function BillRow({bill,month,ledger,onConfirm,onSettle,onReverse,closed,operational}:{bill:Bill;month:string;ledger:Ledger;onConfirm:(id:string,raw:string)=>void;onSettle:(id:string,account:string,date:string,raw:string)=>void;onReverse:(id:string,movement:string,date:string)=>void;closed:boolean;operational?:OperationalFinance}) {
  const [amount,setAmount]=useState(amountText(bill.actual??bill.estimate));
  const [account,setAccount]=useState(ledger.accounts[0]?.id??"");
  const selectedAccount=ledger.accounts.some(a=>a.id===account)?account:ledger.accounts[0]?.id??"";
  const [date,setDate]=useState(operational?.today??bill.due);
  const [payment,setPayment]=useState("");
  const paymentValue=payment||amountText(outstanding(bill));
  const [reverseDate,setReverseDate]=useState(operational?.today??bill.due);
  return <article data-finance-bill={bill.id} className="min-w-0 rounded-xl border border-[var(--line)] p-3 space-y-2">
    <div className="flex flex-wrap justify-between gap-2"><div className="min-w-0"><p className="break-words font-bold">{bill.description}</p><p className="text-xs text-gray-500">{natureLabel[bill.nature]} · Vence {bill.due.split("-").reverse().join("/")}</p></div><strong className="text-sm">{money(bill.actual??bill.estimate)}</strong></div>
    <p className="text-xs text-gray-600">{bill.settled?"Liquidada":bill.actual===null?"Valor estimado — confirmar":"Valor definido — não liquidada"} · Orçamento {money(bill.estimate)} · Pendente {money(outstanding(bill,bill.estimate))}</p>
    {!bill.settled&&<details className="text-sm">
      <summary className="cursor-pointer font-bold text-[var(--brand)]">Atualizar ou liquidar</summary>
      {!closed&&!bill.locked&&<form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();onConfirm(bill.id,amount);}}>
        <label className="min-w-0 flex-1">Valor real (R$)<AdminInput required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><AdminButton type="submit" variant="secondary">Confirmar</AdminButton>
      </form>}
      <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();onSettle(bill.id,selectedAccount,date,paymentValue);setPayment("");}}>
        <label htmlFor={"finance-account-"+bill.id}>Conta financeira<AdminSelect id={"finance-account-"+bill.id} aria-label="Conta financeira" value={selectedAccount} onChange={e=>setAccount(e.target.value)}>{ledger.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</AdminSelect></label>
        <label>Data da liquidação<AdminInput type="date" required min={operational?.start??"2026-12-01"} max={operational?.today??"2027-02-28"} value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label>Valor a liquidar (R$)<AdminInput required inputMode="decimal" value={paymentValue} onChange={e=>setPayment(e.target.value)}/></label>
        <AdminButton type="submit" disabled={bill.actual===null||outstanding(bill)<=0||!selectedAccount}>{bill.kind==="expense"?"Registrar pagamento":"Registrar recebimento"}</AdminButton>
      </form>
      <p className="mt-2 text-xs text-gray-500">Liquidação lança no caixa uma única vez. Não registre novamente na aba Caixa. Competência: {monthLabel(month)}.</p>
    </details>}
    {ledger.movements.some(m=>m.billId===bill.id&&!m.reversalOf&&!ledger.movements.some(r=>r.reversalOf===m.id))&&<details className="text-sm"><summary className="cursor-pointer font-bold">Liquidações e estornos</summary><label>Data do estorno<AdminInput type="date" min={operational?.start??"2026-12-01"} max={operational?.today??"2027-02-28"} value={reverseDate} onChange={e=>setReverseDate(e.target.value)}/></label>{ledger.movements.filter(m=>m.billId===bill.id&&!m.reversalOf&&!ledger.movements.some(r=>r.reversalOf===m.id)).map(m=><div key={m.id} className="flex flex-wrap items-center gap-2 py-2"><span>{m.date} · {money(m.cents)}</span><AdminButton variant="secondary" onClick={()=>onReverse(bill.id,m.id,reverseDate)}>Estornar</AdminButton></div>)}</details>}
  </article>;
}

export default function PlanningWorkspace({ledger,onLedger,operational}:{ledger:Ledger;onLedger:(next:Ledger)=>void;operational?:OperationalFinance}) {
  const months=operational?.months??MONTHS;
  const [plan,setPlan]=useState(()=>operational?(operational.snapshot?.plan??{rules:[],bills:[]}):demoPlan());
  const [orders,setOrders]=useState<LinkedOrder[]>(operational?.snapshot?.orders??[]);
  const [closings,setClosings]=useState<Closing[]>(operational?.snapshot?.closings??[]);
  const [orderId,setOrderId]=useState("");
  const [gross,setGross]=useState("");
  const [fee,setFee]=useState("0");
  const [payoutDay,setPayoutDay]=useState("15");
  const [attest,setAttest]=useState(false);
  const [month,setMonth]=useState<string>(operational?.today.slice(0,7)??"2026-12");
  const [area,setArea]=useState<"overview"|"bills"|"results">("overview");
  const [assumptions,setAssumptions]=useState<Record<string,Assumptions>>(operational?.snapshot?.assumptions??{});
  const [kind,setKind]=useState<Direction>("expense");
  const [nature,setNature]=useState<Nature>("fixed");
  const [description,setDescription]=useState("");
  const [estimate,setEstimate]=useState("");
  const [dueDay,setDueDay]=useState("5");
  const [categoryId,setCategoryId]=useState("supplies");
  const [recurring,setRecurring]=useState(true);
  const [filter,setFilter]=useState<"all"|Direction>("all");
  const [feedback,setFeedback]=useState<{text:string;error:boolean}|null>(null);
  const closing=closings.find(c=>c.month===month);
  const source=operational?.sales[month];
  const defaults=():Assumptions=>operational?{budgetRevenue:0,salesToDate:source?.cents??0,elapsedDays:month>operational.today.slice(0,7)?0:Math.min(26,month===operational.today.slice(0,7)?Number(operational.today.slice(-2)):26),operatingDays:Math.min(26,Number(dueDate(month,31,months).slice(-2))),targetMargin:20,ticketCents:source?.count?Math.round(source.cents/source.count):0}:initial(month);
  const stored=assumptions[month]??defaults();
  const a=source&&!closing?{...stored,salesToDate:source.cents,ticketCents:source.count?Math.round(source.cents/source.count):0}:stored;
  const bills=useMemo(()=>monthlyBills(plan,month,months),[plan,month,months]);
  const report=useMemo(()=>{try{return projectMonth(bills,a);}catch{return null;}},[bills,a]);
  const change=(field:keyof Assumptions,value:number)=>!closing&&setAssumptions(prev=>({...prev,[month]:{...(prev[month]??defaults()),[field]:value}}));
  const execute=(fn:()=>void)=>{try{fn();setFeedback({text:operational?"Alteração pendente de gravação.":"Alteração aplicada à simulação.",error:false});}catch(error){setFeedback({text:error instanceof Error?error.message:"Não foi possível concluir.",error:true});}};
  const options=ledger.categories.filter(c=>c.kind===kind);
  const category=options.some(c=>c.id===categoryId)?categoryId:options[0]?.id??"";
  const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();execute(()=>{
    if(closing || (recurring&&nature!=="occasional"&&closings.some(c=>c.month>=month)))throw new Error("Competência fechada.");
    if(!category)throw new Error("Crie uma categoria na aba Caixa.");
    setPlan(addRule(plan,{id:crypto.randomUUID(),description,kind,nature,estimate:parseCents(estimate,true),firstMonth:month,dueDay:Number(dueDay),recurring:nature!=="occasional"&&recurring,categoryId:category},months));
    setDescription("");setEstimate("");
  });};
  const confirm=(id:string,raw:string)=>execute(()=>{if(closing)throw new Error("Competência fechada.");setPlan(confirmBill(plan,month,id,parseCents(raw,true),months));});
  const settle=(id:string,account:string,date:string,raw:string)=>execute(()=>{
    const bill=bills.find(b=>b.id===id);if(!bill)throw new Error("Conta não encontrada.");
    const next=partialSettlement(bill,parseCents(raw),crypto.randomUUID(),account,date);
    const nextLedger=addMovement(ledger,next.movement,operational?.start,operational?.today);
    onLedger(nextLedger);setPlan(saveBill(plan,next.bill));
  });
  const reverse=(id:string,movementId:string,date:string)=>execute(()=>{
    const bill=bills.find(b=>b.id===id);const original=ledger.movements.find(m=>m.id===movementId);
    if(!bill||!original)throw new Error("Liquidação não encontrada.");
    const next=reversal(bill,original,ledger.movements,crypto.randomUUID(),date);
    const nextLedger=addMovement(ledger,next.movement,operational?.start,operational?.today);onLedger(nextLedger);setPlan(saveBill(plan,next.bill));
  });
  const link=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();execute(()=>{
    if(closing)throw new Error("Competência fechada.");
    const reference=source?.orders.find(o=>o.id===orderId);
    if(operational&&!reference)throw new Error("Selecione um pedido concluído da loja.");
    const order=linkedOrder(orders,{id:orderId.trim(),month,gross:reference?.gross??parseCents(gross),fees:parseCents(fee,true),dueDay:Number(payoutDay)},months);
    let next=addRule(plan,{id:"order-"+order.id,description:(operational?"Repasse ":"Repasse fictício ")+order.id,kind:"income",nature:"occasional",categoryId:"sales",estimate:order.net,firstMonth:month,dueDay:order.dueDay,recurring:false},months);
    const net=monthlyBills(next,month,months).find(b=>b.ruleId==="order-"+order.id)!;
    next=saveBill(next,{...net,locked:true});
    if(order.fees>0){next=addRule(next,{id:"fee-"+order.id,description:(operational?"Taxa retida ":"Taxa retida fictícia ")+order.id,kind:"expense",nature:"variable",categoryId:"fees",estimate:order.fees,firstMonth:month,dueDay:order.dueDay,recurring:false},months);const tax=monthlyBills(next,month,months).find(b=>b.ruleId==="fee-"+order.id)!;next=saveBill(next,{...tax,actual:order.fees,paid:order.fees,settled:true,locked:true});}
    setPlan(next);setOrders([...orders,order]);setOrderId("");setGross("");setFee("0");
  });};
  const close=()=>execute(()=>{if(closing)throw new Error("Mês já fechado.");if(operational&&!canCloseMonth(month,operational.today))throw new Error("A competência ainda não terminou.");if(a.operatingDays>Number(dueDate(month,31,months).slice(-2)))throw new Error("Dias de funcionamento inválidos.");const result=monthlyClosing(month,bills,orders,a,attest);setAssumptions(prev=>({...prev,[month]:a}));setClosings([...closings,result]);setAttest(false);});
  return <div className="space-y-4">
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-black">Planejamento mensal</h2><label className="text-sm" htmlFor="finance-planning-month">Mês <AdminSelect id="finance-planning-month" aria-label="Mês" value={month} onChange={e=>{setMonth(e.target.value);setOrderId("");setFeedback(null);setAttest(false);}}>{months.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</AdminSelect></label></div>
      <p className="text-xs text-gray-500">{operational?"Competências reais da loja.":"Valores fictícios por competência."} Contas recorrentes aparecem automaticamente em cada mês. Orçamento não é pagamento.</p>
      {report&&<><p className="text-xs text-gray-500">Resultado gerencial projetado</p><p className={"break-words text-3xl font-black "+((report.result??0)<0?"text-red-700":"text-gray-950")}>{money(report.result)}</p><p className="text-sm">Margem projetada: {report.margin===null?"—":report.margin.toFixed(1).replace(".",",")+"%"}</p><div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[{label:"Vendas projetadas",value:report.forecastRevenue},{label:"Despesas projetadas",value:report.forecastExpense},{label:"A pagar (inclui estimativas)",value:report.payable},{label:"A receber",value:report.receivable}].map(m=><div key={m.label} className="rounded-xl border border-[var(--line)] p-3 min-w-0"><p className="text-xs text-gray-500">{m.label}</p><p className="break-words font-bold">{money(m.value)}</p></div>)}</div></>}
      {!report&&<p role="alert" className="text-sm text-red-700">Revise os valores e dias informados. Dias transcorridos não podem exceder os dias de funcionamento.</p>}
      {source&&<p className="text-sm font-semibold">{source.count} pedidos concluídos · {money(source.cents)} em vendas de origem</p>}<p className="text-xs text-gray-500">Estimativa gerencial, não lucro contábil. Não inclui estoque, depreciação nem despesas omitidas. Recebíveis já incluídos nas vendas não são somados novamente.</p>
    </section>
    <nav aria-label="Áreas do planejamento" className="grid grid-cols-3 gap-2">{([{id:"overview",name:"Visão geral"},{id:"bills",name:"Contas"},{id:"results",name:"Resultados"}] as const).map(x=><AdminButton key={x.id} className="min-w-0 px-1 text-xs sm:text-sm" variant={area===x.id?"primary":"secondary"} aria-pressed={area===x.id} onClick={()=>setArea(x.id)}>{x.name}</AdminButton>)}</nav>
    <div className={area==="overview"?"space-y-4":"hidden"}>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Premissas e metas</h2>{closing&&<p role="status" className="text-sm font-bold">Competência fechada; valores de resultado congelados. Liquidações continuam permitidas.</p>}
      <p className="text-xs text-gray-500">{operational?"Faturamento dos pedidos concluídos não marcados como teste, por data de criação. Não equivale a recebimento. Atualize os dados para obter os valores atuais; vendas fora do sistema não estão incluídas. Informe os dias efetivamente trabalhados; o valor inicial é uma estimativa.":"Informe todas as vendas do mês até a data simulada, inclusive as ainda não recebidas."} Vendas e despesas avulsas do caixa não alimentam o orçamento automaticamente.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {([{field:"budgetRevenue",label:"Orçamento de vendas (R$)"},{field:"salesToDate",label:"Vendas realizadas (R$)"},{field:"ticketCents",label:"Ticket médio (R$)"}] as const).map(x=><label key={x.field} className="min-w-0 text-sm">{x.label}<AdminInput disabled={!!closing||Boolean(operational&&(x.field==="salesToDate"||x.field==="ticketCents"))} type="number" min="0" max="1000000" step="0.01" value={a[x.field]/100} onChange={e=>change(x.field,Math.round(Number(e.target.value)*100))}/></label>)}
        <label className="text-sm">Dias de funcionamento<AdminInput disabled={!!closing} type="number" min="1" max={Number(dueDate(month,31,months).slice(-2))} value={a.operatingDays} onChange={e=>change("operatingDays",Math.min(Number(e.target.value),Number(dueDate(month,31,months).slice(-2))))}/></label>
        <label className="text-sm">Dias já trabalhados<AdminInput disabled={!!closing} type="number" min="0" max={a.operatingDays} value={a.elapsedDays} onChange={e=>change("elapsedDays",Number(e.target.value))}/></label>
        <label className="text-sm">Margem desejada (%)<AdminInput disabled={!!closing} type="number" min="0" max="99" step="0.5" value={a.targetMargin} onChange={e=>change("targetMargin",Number(e.target.value))}/></label>
      </div>
      {report&&<><div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[{label:"Equilíbrio estimado",value:money(report.breakEven)},{label:"Meta mensal",value:money(report.target)},{label:"Falta vender",value:money(report.remaining)},{label:"Meta por dia restante",value:money(report.daily)}].map(m=><div key={m.label} className="rounded-xl bg-gray-50 p-3 min-w-0"><p className="text-xs text-gray-500">{m.label}</p><p className="break-words font-bold">{m.value}</p></div>)}</div><p className="text-sm">Pedidos por dia restante: {report.ordersPerDay??"—"}</p><p className="text-xs text-gray-500">Projeção linear pelo ritmo de vendas. Equilíbrio supõe despesas variáveis proporcionais às vendas ({report.variableRate===null?"sem base":(100*report.variableRate).toFixed(1)+"%"}). Despesas fixas e eventuais permanecem constantes. Meta sem contribuição suficiente fica indisponível.</p></>}
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Orçamento × previsão atualizada</h2>
      {report&&<div className="grid grid-cols-2 gap-2">{[{label:"Despesas orçadas",value:report.budgetExpense},{label:"Despesas com valor definido",value:report.confirmedExpense},{label:"Resultado orçado",value:report.budgetResult},{label:"Despesas projetadas",value:report.forecastExpense}].map(m=><div key={m.label} className="rounded-xl border border-[var(--line)] p-3 min-w-0"><p className="text-xs text-gray-500">{m.label}</p><p className="break-words font-bold">{money(m.value)}</p></div>)}</div>}
      {report&&<p className="text-xs text-gray-500">{report.unconfirmed} despesas aguardam confirmação. O valor definido substitui a estimativa, mas não altera o orçamento original.</p>}
    </section>
    </div>
    <div className={area==="bills"?"space-y-4":"hidden"}>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Cadastrar conta</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm" htmlFor="finance-bill-kind">Tipo<AdminSelect id="finance-bill-kind" aria-label="Tipo" value={kind} onChange={e=>setKind(e.target.value as Direction)}><option value="expense">A pagar</option><option value="income">A receber</option></AdminSelect></label>
        <label className="text-sm" htmlFor="finance-bill-nature">Natureza<AdminSelect id="finance-bill-nature" aria-label="Natureza" value={nature} onChange={e=>setNature(e.target.value as Nature)}>{Object.entries(natureLabel).map(([id,name])=><option key={id} value={id}>{name}</option>)}</AdminSelect></label>
        <label className="text-sm sm:col-span-2">{operational?"Descrição":"Descrição fictícia"}<AdminInput required maxLength={120} value={description} onChange={e=>setDescription(e.target.value)}/></label>
        <label className="text-sm">Valor previsto (R$)<AdminInput required inputMode="decimal" value={estimate} onChange={e=>setEstimate(e.target.value)}/></label>
        <label className="text-sm">Dia do vencimento<AdminInput required type="number" min="1" max="31" value={dueDay} onChange={e=>setDueDay(e.target.value)}/></label>
        <label className="text-sm" htmlFor="finance-bill-category">Categoria<AdminSelect id="finance-bill-category" aria-label="Categoria" value={category} onChange={e=>setCategoryId(e.target.value)}>{options.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</AdminSelect></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={nature!=="occasional"&&recurring} disabled={nature==="occasional"} onChange={e=>setRecurring(e.target.checked)}/> Repetir nos próximos meses</label>
        <AdminButton type="submit" disabled={!!closing}>{operational?"Cadastrar conta":"Cadastrar na simulação"}</AdminButton>
      </form>
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">{operational?"Pedidos e repasses":"Pedidos e repasses fictícios"}</h2>
      <p className="text-xs text-gray-500">{operational?"Selecione pedidos concluídos da loja (até 100 mais recentes da competência, sem dados pessoais). O bruto já está no faturamento. Informe a taxa e o vencimento após conferir o extrato.":"Informe pedidos sintéticos, nunca IDs reais. Inclua o valor bruto no faturamento manual."} A taxa retida entra nas despesas uma vez; somente o líquido entra no caixa ao receber. Não cadastre a mesma taxa ou repasse novamente.</p>
      <form onSubmit={link} className="grid gap-2 sm:grid-cols-2">{operational?<label>Pedido<AdminSelect id="finance-source-order" aria-label="Pedido concluído" value={orderId} onChange={e=>setOrderId(e.target.value)}><option value="">Selecionar pedido</option>{source?.orders.filter(o=>!orders.some(x=>x.id===o.id)).map(o=><option key={o.id} value={o.id}>{o.day} · {o.id.slice(0,8)} · {money(o.gross)}</option>)}</AdminSelect></label>:<><label>ID fictício<AdminInput required maxLength={36} value={orderId} onChange={e=>setOrderId(e.target.value)}/></label><label>Venda bruta (R$)<AdminInput required inputMode="decimal" value={gross} onChange={e=>setGross(e.target.value)}/></label></>}<label>Taxa retida (R$)<AdminInput required inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)}/></label><label>Dia previsto do repasse<AdminInput required type="number" min="1" max="31" value={payoutDay} onChange={e=>setPayoutDay(e.target.value)}/></label><AdminButton type="submit" disabled={!!closing}>{operational?"Vincular repasse":"Vincular pedido fictício"}</AdminButton></form>
      {orders.filter(o=>o.month===month).map(o=><div key={o.id} className="rounded-xl border p-3 text-sm"><strong>{o.id}</strong> · Bruto {money(o.gross)} · Taxa {money(o.fees)} · Repasse {money(o.net)}</div>)}
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Contas a pagar e receber</h2>
      <label className="text-sm" htmlFor="finance-bill-filter">Exibir <AdminSelect id="finance-bill-filter" aria-label="Exibir" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">Todas</option><option value="expense">A pagar</option><option value="income">A receber</option></AdminSelect></label>
      <div className="grid gap-2 lg:grid-cols-2">{bills.filter(b=>filter==="all"||b.kind===filter).map(b=><BillRow key={b.id} bill={b} month={month} ledger={ledger} onConfirm={confirm} onSettle={settle} onReverse={reverse} closed={!!closing} operational={operational}/>)}</div>
      {bills.filter(b=>filter==="all"||b.kind===filter).length===0&&<p className="text-sm text-gray-500">Nenhuma conta neste filtro.</p>}
    </section>
    </div>
    <div className={area==="results"?"space-y-4":"hidden"}>
    <section className="surface-card space-y-3 rounded-2xl p-4"><h2 className="text-lg font-black">Fechamento e resultado gerencial</h2>
      <p className="text-xs text-gray-500">Resultado por competência: faturamento bruto informado menos despesas confirmadas, inclusive taxas retidas. Não é contabilidade fiscal nem saldo de caixa. Pagamentos posteriores não alteram o resultado fechado.</p>
      {closing?<>{source&&source.cents!==closing.revenue&&<p role="alert" className="text-sm text-red-700">As vendas de origem mudaram após o fechamento. Resultado preservado; solicite revisão antes de usar a margem.</p>}<div className="grid grid-cols-2 gap-2">{[{n:"Receita",v:closing.revenue},{n:"Despesas",v:closing.expenses},{n:"Taxas vinculadas (já nas despesas)",v:closing.fees},{n:"Resultado realizado",v:closing.result},{n:"Resultado orçado",v:closing.budgetResult},{n:"Diferença",v:closing.result-closing.budgetResult}].map(m=><div key={m.n} className="rounded-xl border p-3"><p className="text-xs">{m.n}</p><strong>{money(m.v)}</strong></div>)}</div><p>Margem: {closing.margin===null?"—":closing.margin.toFixed(1)+"%"}</p></>:<><label className="flex gap-2 text-sm"><input type="checkbox" checked={attest} onChange={e=>setAttest(e.target.checked)}/> Confirmei todas as vendas brutas e despesas da competência, sem duplicar taxas ou repasses.</label><AdminButton disabled={!attest||Boolean(operational&&!canCloseMonth(month,operational.today))} onClick={close}>{operational?"Fechar competência":"Fechar competência simulada"}</AdminButton></>}
    </section>
    <FinancialIntelligencePanel ledger={ledger} plan={plan} bills={bills} closings={closings} month={month} assumptions={a} report={report} operational={operational}/>
    </div>
    <LocalPersistence operational={operational} state={{version:1,ledger,plan,assumptions,orders,closings}} onLoad={s=>{onLedger(s.ledger);setPlan(s.plan);setAssumptions(s.assumptions);setOrders(s.orders);setClosings(s.closings);setAttest(false);setFeedback(null);}}/>
    {feedback&&<p role={feedback.error?"alert":"status"} className={"sticky bottom-2 rounded-xl border bg-white p-3 text-sm "+(feedback.error?"text-red-700":"text-emerald-700")}>{feedback.text}</p>}
  </div>;
}
