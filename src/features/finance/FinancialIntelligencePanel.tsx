"use client";

import { useMemo, useState } from "react";
import { AdminInput, AdminSelect } from "@/components/ui/admin-primitives";
import { cashReport, DEMO_END, DEMO_START, type Ledger } from "./ledger";
import { monthlyBills, MONTHS, type Plan, type Assumptions, type Bill, type projectMonth } from "./planning";
import type { Closing } from "./cycle2";
import type { OperationalFinance } from "./operational-types";
import { historyForecast, expenseAnomalies, cashRisk, scenario, recommendations } from "./intelligence";

const money=(value:number|null)=>value===null?"—":(value/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const percent=(value:number|null)=>value===null?"—":value.toFixed(1).replace(".",",")+"%";
const dateLabel=(value:string)=>value.split("-").reverse().join("/");
function Metric({label,value}:{label:string;value:string}){
  return <div className="min-w-0 rounded-xl border border-[var(--line)] p-3"><p className="text-xs text-gray-500">{label}</p><p className="break-words font-black tabular-nums">{value}</p></div>;
}
export default function FinancialIntelligencePanel({ledger,plan,bills,closings,month,assumptions,report,operational}:{ledger:Ledger;plan:Plan;bills:Bill[];closings:Closing[];month:string;assumptions:Assumptions;report:ReturnType<typeof projectMonth>|null;operational?:OperationalFinance}){
  const [asOf,setAsOf]=useState(operational?.today??"2026-12-05");
  const [horizon,setHorizon]=useState(7);
  const [salesChange,setSalesChange]=useState(0);
  const [variableChange,setVariableChange]=useState(0);
  const months=operational?.months??MONTHS;
  const allBills=useMemo(()=>months.flatMap(m=>monthlyBills(plan,m,months)),[plan,months]);
  const history=useMemo(()=>{try{return historyForecast(closings,month,assumptions.salesToDate);}catch{return null;}},[closings,month,assumptions.salesToDate]);
  const anomalies=useMemo(()=>expenseAnomalies(bills,allBills,closings.map(c=>c.month)),[bills,allBills,closings]);
  const risk=useMemo(()=>{
    try{
      const last=ledger.movements.reduce<string|null>((latest,m)=>!latest||m.date>latest?m.date:latest,null);
      if(!ledger.accounts.length)return null;
      return cashRisk(allBills,asOf,horizon,operational?.end??DEMO_END,cashReport(ledger,operational?.start??DEMO_START,asOf,operational?.start??DEMO_START,operational?.today??DEMO_END).balance,last);
    }catch{return null;}
  },[allBills,ledger,asOf,horizon,operational]);
  const closed=closings.find(c=>c.month===month);
  const expenses=bills.filter(b=>b.kind==="expense");
  const fixed=expenses.filter(b=>b.nature!=="variable").reduce((s,b)=>s+(b.actual??b.estimate),0);
  const variable=expenses.filter(b=>b.nature==="variable").reduce((s,b)=>s+(b.actual??b.estimate),0);
  const base=report?.forecastRevenue??history?.forecast?.revenue??assumptions.budgetRevenue;
  const baseLabel=report?.forecastRevenue!==null&&report?.forecastRevenue!==undefined?"ritmo atual":history?.forecast?"média histórica":"orçamento informado";
  let simulated:ReturnType<typeof scenario>|null=null;
  try{simulated=scenario(base,fixed,variable,salesChange,variableChange);}catch{/* Invalid inputs do not produce a result. */}
  const actions=history?recommendations(history,anomalies,risk,closed?null:report?.margin??null,assumptions.targetMargin):[];
  const trend=history?[...history.trend,...(closed?[closed]:[])]:[];
  return <section aria-label="Inteligência financeira" className="surface-card space-y-4 rounded-2xl p-4">
    <div><h2 className="text-lg font-black">Inteligência financeira</h2><p className="text-xs text-gray-500">{operational?"Análises gerenciais da loja.":"Análises locais com dados fictícios."} Sem ações automáticas ou promessas de resultado.</p></div>
    {actions.length>0&&<div className="space-y-2 rounded-xl border border-[var(--line)] p-3"><h3 className="font-bold">Ações recomendadas</h3>{actions.map(action=><p key={action} className="text-sm text-gray-700">{action}</p>)}</div>}
    <details open className="rounded-xl border border-[var(--line)] p-3">
      <summary className="cursor-pointer font-bold">Vencimentos e risco de caixa</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm">Data de referência do caixa<AdminInput type="date" min={operational?.start??DEMO_START} max={operational?.today??DEMO_END} value={asOf} onChange={e=>setAsOf(e.target.value)}/></label><label className="text-sm">Horizonte<AdminSelect value={String(horizon)} onChange={e=>setHorizon(Number(e.target.value))}><option value="7">7 dias</option><option value="30">30 dias</option></AdminSelect></label></div>
      {risk?<div className="mt-3 space-y-3"><p className="text-xs text-gray-500">Até {dateLabel(risk.end)}. Inclui vencidos como exigíveis hoje, valores estimados e repasses líquidos pendentes. Não presume novas vendas; pagamentos antes dos recebimentos do dia.</p><div className="grid grid-cols-2 gap-2"><Metric label="Menor caixa, com repasses previstos" value={money(risk.minExpected)}/><Metric label="Menor caixa, sem novos recebimentos" value={money(risk.minConservative)}/><Metric label="Saldo final, com repasses previstos" value={money(risk.expected)}/><Metric label="Saldo final, sem novos recebimentos" value={money(risk.conservative)}/></div>
      <p role="status" className={risk.firstRisk?"text-sm font-bold text-red-700":"text-sm text-gray-600"}>{risk.firstRisk?"Possível insuficiência sem recebimentos a partir de "+dateLabel(risk.firstRisk):"Sem saldo negativo no cenário conservador deste horizonte."}</p>
      <h4 className="font-bold text-sm">Contas pendentes no horizonte ({risk.pending.length})</h4>
      <div className="max-h-72 space-y-2 overflow-auto">{risk.pending.map(p=><article key={p.id} className="flex flex-wrap justify-between gap-2 border-t border-[var(--line)] pt-2 text-sm"><div><p className="break-words font-semibold">{p.description}</p><p className="text-xs text-gray-500">{p.overdue?"Vencida":"Vence"} {dateLabel(p.due)} · {p.kind==="expense"?"A pagar":"A receber"}{p.estimated?" · Estimativa":""}</p></div><strong>{money(p.amount)}</strong></article>)}{!risk.pending.length&&<p className="text-sm text-gray-500">Nenhuma conta pendente.</p>}</div></div>:<p role="status" className="mt-2 text-sm text-amber-800">Não foi possível projetar o caixa. Escolha uma data que inclua todas as movimentações já registradas e esteja no período demonstrativo.</p>}
      <p className="mt-2 text-xs text-gray-500">Saldo consolidado, sem verificar disponibilidade em cada conta, novos gastos ou recebimentos não cadastrados. Não é conciliação bancária.</p>
    </details>
    <details open className="rounded-xl border border-[var(--line)] p-3">
      <summary className="cursor-pointer font-bold">Histórico e evolução da margem</summary>
      {history?.forecast?<div className="mt-3 space-y-2"><p className="text-xs text-gray-500">Média dos {history.months} últimos meses consecutivos fechados, sem ajuste sazonal; vendas projetadas nunca abaixo das vendas já informadas. Referência alternativa ao ritmo atual, não garantia.</p><div className="grid grid-cols-2 gap-2"><Metric label="Faturamento de referência" value={money(history.forecast.revenue)}/><Metric label="Despesas de referência" value={money(history.forecast.expenses)}/><Metric label="Resultado de referência" value={money(history.forecast.result)}/><Metric label="Margem de referência" value={percent(history.forecast.margin)}/></div></div>:<p className="mt-2 text-sm text-gray-600">Previsão histórica indisponível: são necessários ao menos dois meses anteriores consecutivos fechados. {!operational&&"Você pode fechar dezembro e janeiro e selecionar fevereiro na simulação."}</p>}
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="py-2">Competência</th><th>Resultado</th><th>Margem</th></tr></thead><tbody>{trend.map(c=><tr key={c.month} className="border-t border-[var(--line)]"><td className="py-2">{dateLabel(c.month)}</td><td>{money(c.result)}</td><td>{percent(c.margin)}</td></tr>)}</tbody></table></div>{!trend.length&&<p className="text-sm text-gray-500">Nenhuma competência fechada até o mês selecionado.</p>}
    </details>
    <details className="rounded-xl border border-[var(--line)] p-3"><summary className="cursor-pointer font-bold">Despesas acima do histórico</summary><p className="mt-2 text-xs text-gray-500">Comparação da mesma regra recorrente com dois ou mais meses anteriores fechados: aumento de pelo menos 25% e R$ 50. Despesas eventuais e estimativas não confirmadas ficam fora.</p>{anomalies.length?anomalies.map(a=><article key={a.id} className="mt-2 rounded-lg border border-[var(--line)] p-2 text-sm"><strong>{a.description} · +{percent(a.percent)}</strong><p>Atual {money(a.actual)} · média {money(a.baseline)} · diferença {money(a.increase)}</p></article>):<p className="mt-2 text-sm text-gray-600">Sem alertas com os critérios e histórico disponíveis; isto não confirma que todas as despesas estão normais.</p>}</details>
    <details className="rounded-xl border border-[var(--line)] p-3"><summary className="cursor-pointer font-bold">Simular cenários</summary><p className="mt-2 text-xs text-gray-500">Base: {baseLabel}, {money(base)}. Custos fixos/eventuais constantes, variações independentes de vendas e despesas variáveis. Nenhum lançamento é modificado.</p>
      <label className="mt-3 block text-sm">Variação de vendas: {salesChange}%<input className="block w-full accent-[var(--brand)]" type="range" min="-50" max="50" step="5" value={salesChange} onChange={e=>setSalesChange(Number(e.target.value))}/></label>
      <label className="mt-3 block text-sm">Variação de despesas variáveis: {variableChange}%<input className="block w-full accent-[var(--brand)]" type="range" min="-50" max="50" step="5" value={variableChange} onChange={e=>setVariableChange(Number(e.target.value))}/></label>
      {simulated?<div className="mt-3 grid grid-cols-2 gap-2"><Metric label="Faturamento" value={money(simulated.revenue)}/><Metric label="Despesas" value={money(simulated.expenses)}/><Metric label="Resultado" value={money(simulated.result)}/><Metric label="Margem" value={percent(simulated.margin)}/></div>:<p className="text-sm text-gray-600">Revise as premissas do planejamento.</p>}
    </details>
    <p className="text-xs text-gray-500">Leitura de contas: contrato técnico para processamento local e revisão humana preparado. Upload e extração PDF/OCR ainda não disponíveis; nenhuma API externa ou serviço pago.</p>
  </section>;
}
