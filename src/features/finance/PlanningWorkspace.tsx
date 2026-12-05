"use client";

import { useMemo, useState, type FormEvent } from "react";
import { AdminButton, AdminInput, AdminSelect } from "@/components/ui/admin-primitives";
import { addMovement, parseCents, type Ledger } from "./ledger";
import { addRule, confirmBill, demoPlan, dueDate, monthlyBills, MONTHS, projectMonth, settleBill, type Assumptions, type Bill, type Direction, type Nature } from "./planning";

const money = (cents:number|null) => cents===null?"—":(cents/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const amountText=(cents:number)=> (cents/100).toFixed(2).replace(".",",");
const monthLabel=(m:string)=>m.split("-").reverse().join("/");
const natureLabel:Record<Nature,string>={fixed:"Fixa",variable:"Variável",occasional:"Eventual"};
const initial=(month:string):Assumptions=>({budgetRevenue:6000000,salesToDate:month==="2026-12"?4000000:0,elapsedDays:month==="2026-12"?20:0,operatingDays:Math.min(26,Number(dueDate(month,31).slice(-2))),targetMargin:20,ticketCents:3500});

function BillRow({bill,month,ledger,onConfirm,onSettle}:{bill:Bill;month:string;ledger:Ledger;onConfirm:(id:string,raw:string)=>void;onSettle:(id:string,account:string,date:string)=>void}) {
  const [amount,setAmount]=useState(amountText(bill.actual??bill.estimate));
  const [account,setAccount]=useState(ledger.accounts[0]?.id??"");
  const [date,setDate]=useState(bill.due);
  return <article className="min-w-0 rounded-xl border border-[var(--line)] p-3 space-y-2">
    <div className="flex flex-wrap justify-between gap-2"><div className="min-w-0"><p className="break-words font-bold">{bill.description}</p><p className="text-xs text-gray-500">{natureLabel[bill.nature]} · Vence {bill.due.split("-").reverse().join("/")}</p></div><strong className="text-sm">{money(bill.actual??bill.estimate)}</strong></div>
    <p className="text-xs text-gray-600">{bill.settled?"Liquidada":bill.actual===null?"Valor estimado — confirmar":"Valor definido — não liquidada"} · Orçamento {money(bill.estimate)}</p>
    {!bill.settled&&<details className="text-sm">
      <summary className="cursor-pointer font-bold text-[var(--brand)]">Atualizar ou liquidar</summary>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();onConfirm(bill.id,amount);}}>
        <label className="min-w-0 flex-1">Valor real (R$)<AdminInput required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><AdminButton type="submit" variant="secondary">Confirmar</AdminButton>
      </form>
      <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();onSettle(bill.id,account,date);}}>
        <label>Conta financeira<AdminSelect value={account} onChange={e=>setAccount(e.target.value)}>{ledger.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</AdminSelect></label>
        <label>Data da liquidação<AdminInput type="date" required min="2026-12-01" max="2027-02-28" value={date} onChange={e=>setDate(e.target.value)}/></label>
        <AdminButton type="submit" disabled={bill.actual===null||bill.actual<=0||!account}>{bill.kind==="expense"?"Registrar pagamento integral":"Registrar recebimento integral"}</AdminButton>
      </form>
      <p className="mt-2 text-xs text-gray-500">Liquidação lança no caixa uma única vez. Não registre novamente na aba Caixa. Competência: {monthLabel(month)}.</p>
    </details>}
  </article>;
}

export default function PlanningWorkspace({ledger,onLedger}:{ledger:Ledger;onLedger:(next:Ledger)=>void}) {
  const [plan,setPlan]=useState(demoPlan);
  const [month,setMonth]=useState<string>("2026-12");
  const [assumptions,setAssumptions]=useState<Record<string,Assumptions>>({});
  const [kind,setKind]=useState<Direction>("expense");
  const [nature,setNature]=useState<Nature>("fixed");
  const [description,setDescription]=useState("");
  const [estimate,setEstimate]=useState("");
  const [dueDay,setDueDay]=useState("5");
  const [categoryId,setCategoryId]=useState("supplies");
  const [recurring,setRecurring]=useState(true);
  const [filter,setFilter]=useState<"all"|Direction>("all");
  const [feedback,setFeedback]=useState<{text:string;error:boolean}|null>(null);
  const a=assumptions[month]??initial(month);
  const bills=useMemo(()=>monthlyBills(plan,month),[plan,month]);
  const report=useMemo(()=>{try{return projectMonth(bills,a);}catch{return null;}},[bills,a]);
  const change=(field:keyof Assumptions,value:number)=>setAssumptions(prev=>({...prev,[month]:{...(prev[month]??initial(month)),[field]:value}}));
  const execute=(fn:()=>void)=>{try{fn();setFeedback({text:"Alteração aplicada à simulação.",error:false});}catch(error){setFeedback({text:error instanceof Error?error.message:"Não foi possível concluir.",error:true});}};
  const options=ledger.categories.filter(c=>c.kind===kind);
  const category=options.some(c=>c.id===categoryId)?categoryId:options[0]?.id??"";
  const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();execute(()=>{
    if(!category)throw new Error("Crie uma categoria na aba Caixa.");
    setPlan(addRule(plan,{id:crypto.randomUUID(),description,kind,nature,estimate:parseCents(estimate,true),firstMonth:month,dueDay:Number(dueDay),recurring:nature!=="occasional"&&recurring,categoryId:category}));
    setDescription("");setEstimate("");
  });};
  const confirm=(id:string,raw:string)=>execute(()=>setPlan(confirmBill(plan,month,id,parseCents(raw,true))));
  const settle=(id:string,account:string,date:string)=>execute(()=>{
    const next=settleBill(plan,month,id,account,date);
    const nextLedger=addMovement(ledger,next.movement);
    onLedger(nextLedger);setPlan(next.plan);
  });
  return <div className="space-y-4">
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-black">Planejamento mensal</h2><label className="text-sm">Mês <AdminSelect value={month} onChange={e=>{setMonth(e.target.value);setFeedback(null);}}>{MONTHS.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</AdminSelect></label></div>
      <p className="text-xs text-gray-500">Valores fictícios por competência. Contas recorrentes aparecem automaticamente em cada mês. Orçamento não é pagamento.</p>
      {report&&<><p className="text-xs text-gray-500">Resultado gerencial projetado</p><p className={"break-words text-3xl font-black "+((report.result??0)<0?"text-red-700":"text-gray-950")}>{money(report.result)}</p><p className="text-sm">Margem projetada: {report.margin===null?"—":report.margin.toFixed(1).replace(".",",")+"%"}</p><div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[{label:"Vendas projetadas",value:report.forecastRevenue},{label:"Despesas projetadas",value:report.forecastExpense},{label:"A pagar (inclui estimativas)",value:report.payable},{label:"A receber",value:report.receivable}].map(m=><div key={m.label} className="rounded-xl border border-[var(--line)] p-3 min-w-0"><p className="text-xs text-gray-500">{m.label}</p><p className="break-words font-bold">{money(m.value)}</p></div>)}</div></>}
      {!report&&<p role="alert" className="text-sm text-red-700">Revise os valores e dias informados. Dias transcorridos não podem exceder os dias de funcionamento.</p>}
      <p className="text-xs text-gray-500">Estimativa gerencial, não lucro contábil. Não inclui estoque, depreciação nem despesas omitidas. Recebíveis já incluídos nas vendas não são somados novamente.</p>
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Premissas e metas</h2>
      <p className="text-xs text-gray-500">Informe todas as vendas do mês até a data simulada, inclusive as ainda não recebidas. Vendas e despesas avulsas do caixa não alimentam o orçamento automaticamente.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {([{field:"budgetRevenue",label:"Orçamento de vendas (R$)"},{field:"salesToDate",label:"Vendas realizadas (R$)"},{field:"ticketCents",label:"Ticket médio (R$)"}] as const).map(x=><label key={x.field} className="min-w-0 text-sm">{x.label}<AdminInput type="number" min="0" max="1000000" step="0.01" value={a[x.field]/100} onChange={e=>change(x.field,Math.round(Number(e.target.value)*100))}/></label>)}
        <label className="text-sm">Dias de funcionamento<AdminInput type="number" min="1" max={Number(dueDate(month,31).slice(-2))} value={a.operatingDays} onChange={e=>change("operatingDays",Math.min(Number(e.target.value),Number(dueDate(month,31).slice(-2))))}/></label>
        <label className="text-sm">Dias já trabalhados<AdminInput type="number" min="0" max={a.operatingDays} value={a.elapsedDays} onChange={e=>change("elapsedDays",Number(e.target.value))}/></label>
        <label className="text-sm">Margem desejada (%)<AdminInput type="number" min="0" max="99" step="0.5" value={a.targetMargin} onChange={e=>change("targetMargin",Number(e.target.value))}/></label>
      </div>
      {report&&<><div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[{label:"Equilíbrio estimado",value:money(report.breakEven)},{label:"Meta mensal",value:money(report.target)},{label:"Falta vender",value:money(report.remaining)},{label:"Meta por dia restante",value:money(report.daily)}].map(m=><div key={m.label} className="rounded-xl bg-gray-50 p-3 min-w-0"><p className="text-xs text-gray-500">{m.label}</p><p className="break-words font-bold">{m.value}</p></div>)}</div><p className="text-sm">Pedidos por dia restante: {report.ordersPerDay??"—"}</p><p className="text-xs text-gray-500">Projeção linear pelo ritmo de vendas. Equilíbrio supõe despesas variáveis proporcionais às vendas ({report.variableRate===null?"sem base":(100*report.variableRate).toFixed(1)+"%"}). Despesas fixas e eventuais permanecem constantes. Meta sem contribuição suficiente fica indisponível.</p></>}
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Orçamento × previsão atualizada</h2>
      {report&&<div className="grid grid-cols-2 gap-2">{[{label:"Despesas orçadas",value:report.budgetExpense},{label:"Despesas com valor definido",value:report.confirmedExpense},{label:"Resultado orçado",value:report.budgetResult},{label:"Despesas projetadas",value:report.forecastExpense}].map(m=><div key={m.label} className="rounded-xl border border-[var(--line)] p-3 min-w-0"><p className="text-xs text-gray-500">{m.label}</p><p className="break-words font-bold">{money(m.value)}</p></div>)}</div>}
      {report&&<p className="text-xs text-gray-500">{report.unconfirmed} despesas aguardam confirmação. O valor definido substitui a estimativa, mas não altera o orçamento original.</p>}
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Cadastrar conta</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Tipo<AdminSelect value={kind} onChange={e=>setKind(e.target.value as Direction)}><option value="expense">A pagar</option><option value="income">A receber</option></AdminSelect></label>
        <label className="text-sm">Natureza<AdminSelect value={nature} onChange={e=>setNature(e.target.value as Nature)}>{Object.entries(natureLabel).map(([id,name])=><option key={id} value={id}>{name}</option>)}</AdminSelect></label>
        <label className="text-sm sm:col-span-2">Descrição fictícia<AdminInput required maxLength={120} value={description} onChange={e=>setDescription(e.target.value)}/></label>
        <label className="text-sm">Valor previsto (R$)<AdminInput required inputMode="decimal" value={estimate} onChange={e=>setEstimate(e.target.value)}/></label>
        <label className="text-sm">Dia do vencimento<AdminInput required type="number" min="1" max="31" value={dueDay} onChange={e=>setDueDay(e.target.value)}/></label>
        <label className="text-sm">Categoria<AdminSelect value={category} onChange={e=>setCategoryId(e.target.value)}>{options.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</AdminSelect></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={nature!=="occasional"&&recurring} disabled={nature==="occasional"} onChange={e=>setRecurring(e.target.checked)}/> Repetir nos próximos meses</label>
        <AdminButton type="submit">Cadastrar na simulação</AdminButton>
      </form>
    </section>
    <section className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Contas a pagar e receber</h2>
      <label className="text-sm">Exibir <AdminSelect value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">Todas</option><option value="expense">A pagar</option><option value="income">A receber</option></AdminSelect></label>
      <div className="grid gap-2 lg:grid-cols-2">{bills.filter(b=>filter==="all"||b.kind===filter).map(b=><BillRow key={b.id} bill={b} month={month} ledger={ledger} onConfirm={confirm} onSettle={settle}/>)}</div>
      {bills.filter(b=>filter==="all"||b.kind===filter).length===0&&<p className="text-sm text-gray-500">Nenhuma conta neste filtro.</p>}
    </section>
    {feedback&&<p role={feedback.error?"alert":"status"} className={"sticky bottom-2 rounded-xl border bg-white p-3 text-sm "+(feedback.error?"text-red-700":"text-emerald-700")}>{feedback.text}</p>}
  </div>;
}
