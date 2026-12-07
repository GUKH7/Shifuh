"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Wallet, Plus, RefreshCw } from "lucide-react";
import { AdminPageShell, AdminPageHeader, AdminInput, AdminSelect, AdminButton } from "@/components/ui/admin-primitives";
import { addAccount, addCategory, addMovement, cashReport, demoLedger, parseCents, DEMO_START, DEMO_END, type AccountKind, type Kind } from "./ledger";

import PlanningWorkspace from "./PlanningWorkspace";
import { emptyLedger, type OperationalFinance } from "./operational-types";

const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateLabel = (date: string) => date.split("-").reverse().join("/");
const kindLabel = (kind: Kind) => kind === "income" ? "Receita" : "Despesa";
const accountLabels: Record<AccountKind, string> = {cash:"Dinheiro", bank:"Banco", platform:"Plataforma"};
const initialDate = "2026-12-05";

export default function FinanceWorkspace({operational}:{operational?:OperationalFinance}={}) {
  const minDate=operational?.start??DEMO_START, maxDate=operational?.today??DEMO_END, today=operational?.today??initialDate;
  const [ledger, setLedger] = useState(()=>operational?(operational.snapshot?.ledger??emptyLedger()):demoLedger());
  const [tab,setTab]=useState<"planning"|"cash">("planning");
  const [demoKey,setDemoKey]=useState(0);
  const [start, setStart] = useState(operational?today.slice(0,7)+"-01":DEMO_START);
  const [end, setEnd] = useState(today);
  const [kind, setKind] = useState<Kind>("income");
  const [accountId, setAccountId] = useState("cash");
  const [categoryId, setCategoryId] = useState("sales");
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountKind, setAccountKind] = useState<AccountKind>("cash");
  const [opening, setOpening] = useState("0");
  const [categoryName, setCategoryName] = useState("");
  const [categoryKind, setCategoryKind] = useState<Kind>("expense");
  const [feedback, setFeedback] = useState<{text:string; error:boolean} | null>(null);
  const [resetRequested, setResetRequested] = useState(false);
  const [page, setPage] = useState(0);

  const report = useMemo(() => {
    try { return cashReport(ledger, start, end,minDate,maxDate); } catch { return null; }
  }, [ledger, start, end,minDate,maxDate]);
  const selectedAccountId=ledger.accounts.some(a=>a.id===accountId)?accountId:ledger.accounts[0]?.id??"";
  const selectedCategories = ledger.categories.filter(c => c.kind === kind);
  const selectedCategoryId = selectedCategories.some(c => c.id === categoryId) ? categoryId : selectedCategories[0]?.id ?? "";
  const commit = (event: FormEvent<HTMLFormElement>, action: () => void) => {
    event.preventDefault();
    try { action(); setFeedback({text:operational?"Alteração pendente de gravação.":"Alteração aplicada à simulação.", error:false}); }
    catch (error) { setFeedback({text:error instanceof Error ? error.message : "Não foi possível concluir a simulação.", error:true}); }
  };
  const submitMovement = (event: FormEvent<HTMLFormElement>) => commit(event, () => {
    setLedger(addMovement(ledger, {id:crypto.randomUUID(), date, accountId:selectedAccountId, categoryId:selectedCategoryId, kind, cents:parseCents(amount), description},minDate,maxDate));
    setDescription(""); setAmount(""); setPage(0);
  });
  const submitAccount = (event: FormEvent<HTMLFormElement>) => commit(event, () => {
    setLedger(addAccount(ledger, {id:crypto.randomUUID(), name:accountName, kind:accountKind, openingCents:parseCents(opening,true)}));
    setAccountName(""); setOpening("0");
  });
  const submitCategory = (event: FormEvent<HTMLFormElement>) => commit(event, () => {
    setLedger(addCategory(ledger, {id:crypto.randomUUID(), name:categoryName, kind:categoryKind}));
    setCategoryName("");
  });
  const reset = () => {
    setDemoKey(k=>k+1); setTab("planning"); setLedger(demoLedger()); setStart(DEMO_START); setEnd(initialDate); setKind("income");
    setAccountId("cash"); setCategoryId("sales"); setDate(initialDate); setDescription(""); setAmount("");
    setAccountName(""); setAccountKind("cash"); setOpening("0"); setCategoryName(""); setCategoryKind("expense");
    setFeedback(null); setResetRequested(false); setPage(0);
  };

  return <AdminPageShell className="space-y-5 pb-16">
    <AdminPageHeader title="Financeiro" description="Controle gerencial de caixa, contas, receitas e despesas." icon={<Wallet size={24}/>}
      action={!operational&&<AdminButton variant="secondary" onClick={()=>setResetRequested(true)}><RefreshCw size={16}/> Restaurar exemplo</AdminButton>}/>
    <div role="note" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{operational?<><strong>Financeiro ativado nesta loja.</strong> Vendas concluídas não representam dinheiro recebido. Cadastre saldos iniciais e despesas; use Salvar alterações no Planejamento para gravar. Nenhuma movimentação bancária automática.</>:<><strong>Ambiente demonstrativo — dados fictícios.</strong> Dados em memória por padrão; gravação opcional somente em Supabase local explicitamente habilitado. Não informe dados reais; não há integração com pedidos, banco, iFood ou pagamentos.</>}</div>
    {resetRequested && <div className="surface-card space-y-2 rounded-2xl p-4"><p>Descartar as alterações demonstrativas?</p><div className="flex gap-2"><AdminButton onClick={reset}>Restaurar</AdminButton><AdminButton variant="secondary" onClick={()=>setResetRequested(false)}>Cancelar</AdminButton></div></div>}
    <nav aria-label="Áreas financeiras" className="flex flex-wrap gap-2"><AdminButton variant={tab==="planning"?"primary":"secondary"} aria-pressed={tab==="planning"} onClick={()=>setTab("planning")}>Planejamento</AdminButton><AdminButton variant={tab==="cash"?"primary":"secondary"} aria-pressed={tab==="cash"} onClick={()=>setTab("cash")}>Caixa e cadastros</AdminButton></nav>
    <div hidden={tab!=="planning"}><PlanningWorkspace key={demoKey} ledger={ledger} onLedger={setLedger} operational={operational}/></div>
    <div hidden={tab!=="cash"} className="space-y-5">
    <section aria-label="Período" className="surface-card grid gap-3 rounded-2xl p-4 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-semibold">Início<AdminInput type="date" min={minDate} max={maxDate} value={start} onChange={e=>{setStart(e.target.value);setPage(0);}}/></label>
      <label className="space-y-1 text-sm font-semibold">Fim<AdminInput type="date" min={minDate} max={maxDate} value={end} onChange={e=>{setEnd(e.target.value);setPage(0);}}/></label>
    </section>
    {!report ? <p role="alert" className="text-sm text-red-700">Selecione um período financeiro válido.</p> : <>
      <section aria-label="Resumo financeiro" className="surface-card space-y-4 rounded-3xl p-5">
        <p className="text-sm text-gray-500">Saldo em {dateLabel(end)}</p>
        <p className="break-words text-3xl font-black tabular-nums text-gray-950 sm:text-4xl">{money(report.balance)}</p>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[{label:"Saldo inicial do período",value:report.opening,tone:"text-gray-900"},{label:"Receitas recebidas",value:report.income,tone:"text-emerald-700"},{label:"Despesas pagas",value:report.expense,tone:"text-red-700"},{label:"Resultado de caixa",value:report.net,tone:report.net>=0?"text-emerald-700":"text-red-700"}].map(metric=><div key={metric.label} className="min-w-0 rounded-2xl border border-[var(--line)] p-3"><p className="text-xs text-gray-600">{metric.label}</p><p className={"mt-1 break-words text-base font-black tabular-nums "+metric.tone}>{money(metric.value)}</p></div>)}
        </div>
        <p className="text-xs text-gray-500">Resultado de caixa não equivale a lucro contábil. Saldos iniciais não são receitas.</p>
      </section>
      <section aria-label="Contas financeiras" className="surface-card space-y-3 rounded-2xl p-4">
        <h2 className="text-lg font-black">Contas financeiras</h2>{!ledger.accounts.length&&<p className="text-sm text-gray-500">Cadastre as contas e os saldos de abertura antes de interpretar o caixa.</p>}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{report.accounts.map(account=><article key={account.id} className="min-w-0 rounded-xl border border-[var(--line)] p-3"><p className="break-words font-semibold">{account.name}</p><p className="text-xs text-gray-500">{accountLabels[account.kind]}</p><p className={"mt-2 break-words text-xl font-black tabular-nums "+(account.balance<0?"text-red-700":"text-gray-950")}>{money(account.balance)}</p></article>)}</div>
      </section>
      <section aria-label="Fluxo de caixa" className="surface-card space-y-3 rounded-2xl p-4">
        <h2 className="text-lg font-black">Fluxo de caixa diário</h2>
        <div className="max-h-80 overflow-auto"><table className="w-full text-left text-xs sm:text-sm"><thead className="sticky top-0 bg-white"><tr><th className="p-2">Data</th><th className="p-2 text-right">Entradas</th><th className="p-2 text-right">Saídas</th><th className="p-2 text-right">Saldo</th></tr></thead><tbody>{report.series.map(day=><tr key={day.date} className="border-t border-[var(--line)]"><td className="p-2">{dateLabel(day.date)}</td><td className="p-2 text-right text-emerald-700">{money(day.income)}</td><td className="p-2 text-right text-red-700">{money(day.expense)}</td><td className="p-2 text-right font-semibold">{money(day.balance)}</td></tr>)}</tbody></table></div>
        <h3 className="font-bold">Totais por categoria</h3>
        {report.categories.length===0?<p className="text-sm text-gray-500">Nenhuma movimentação neste período.</p>:<div className="grid gap-2 sm:grid-cols-2">{report.categories.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-gray-50 p-3 text-sm"><span>{c.name} · {kindLabel(c.kind)}</span><strong>{money(c.cents)}</strong></div>)}</div>}
      </section>
    </>}
    <section aria-label="Lançamentos e cadastros" className="grid gap-4 lg:grid-cols-2">
      <form onSubmit={submitMovement} className="surface-card space-y-3 rounded-2xl p-4">
        <h2 className="text-lg font-black">Nova movimentação</h2>
        <label className="block space-y-1 text-sm font-semibold">Tipo<AdminSelect value={kind} onChange={e=>setKind(e.target.value as Kind)}><option value="income">Receita recebida</option><option value="expense">Despesa paga</option></AdminSelect></label>
        <label className="block space-y-1 text-sm font-semibold">{operational?"Descrição":"Descrição fictícia"}<AdminInput required maxLength={120} value={description} onChange={e=>setDescription(e.target.value)}/></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm font-semibold">Valor (R$)<AdminInput required inputMode="decimal" placeholder="0,00" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
          <label className="block space-y-1 text-sm font-semibold">Data<AdminInput required type="date" min={minDate} max={maxDate} value={date} onChange={e=>setDate(e.target.value)}/></label>
          <label className="block space-y-1 text-sm font-semibold">Conta<AdminSelect value={selectedAccountId} onChange={e=>setAccountId(e.target.value)}>{ledger.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</AdminSelect></label>
          <label className="block space-y-1 text-sm font-semibold">Categoria<AdminSelect value={selectedCategoryId} onChange={e=>setCategoryId(e.target.value)}>{selectedCategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</AdminSelect></label>
        </div>
        <AdminButton type="submit"><Plus size={16}/> {operational?"Registrar movimentação":"Registrar na simulação"}</AdminButton>
      </form>
      <div className="space-y-4">
        <form onSubmit={submitAccount} className="surface-card space-y-3 rounded-2xl p-4">
          <h2 className="text-lg font-black">Nova conta</h2>
          <label className="block space-y-1 text-sm font-semibold">Nome<AdminInput required maxLength={60} value={accountName} onChange={e=>setAccountName(e.target.value)}/></label>
          <label className="block space-y-1 text-sm font-semibold">Tipo<AdminSelect value={accountKind} onChange={e=>setAccountKind(e.target.value as AccountKind)}>{Object.entries(accountLabels).map(([id,name])=><option key={id} value={id}>{name}</option>)}</AdminSelect></label>
          <label className="block space-y-1 text-sm font-semibold">Saldo inicial em {dateLabel(minDate)} (R$)<AdminInput required inputMode="decimal" value={opening} onChange={e=>setOpening(e.target.value)}/></label>
          <AdminButton type="submit">Adicionar conta</AdminButton>
        </form>
        <form onSubmit={submitCategory} className="surface-card space-y-3 rounded-2xl p-4">
          <h2 className="text-lg font-black">Categorias</h2>
          <div className="max-h-36 overflow-auto text-sm">{ledger.categories.map(c=><p key={c.id} className="break-words py-1">{c.name} · {kindLabel(c.kind)}</p>)}</div>
          <label className="block space-y-1 text-sm font-semibold">Nome<AdminInput required maxLength={60} value={categoryName} onChange={e=>setCategoryName(e.target.value)}/></label>
          <label className="block space-y-1 text-sm font-semibold">Natureza<AdminSelect value={categoryKind} onChange={e=>setCategoryKind(e.target.value as Kind)}><option value="income">Receita</option><option value="expense">Despesa</option></AdminSelect></label>
          <AdminButton type="submit">Adicionar categoria</AdminButton>
        </form>
      </div>
      {feedback && <p role={feedback.error?"alert":"status"} className={"lg:col-span-2 rounded-xl border p-3 text-sm "+(feedback.error?"border-red-200 text-red-700":"border-emerald-200 text-emerald-700")}>{feedback.text}</p>}
    </section>
    {report && <section aria-label="Movimentações" className="surface-card space-y-3 rounded-2xl p-4">
      <h2 className="text-lg font-black">Movimentações do período</h2>
      {report.movements.length===0?<p className="text-sm text-gray-500">Sem movimentações.</p>:report.movements.slice(page*20,page*20+20).map(m=><article key={m.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line)] py-2"><div className="min-w-0"><p className="break-words font-semibold">{m.description}</p><p className="break-words text-xs text-gray-500">{dateLabel(m.date)} · {ledger.accounts.find(a=>a.id===m.accountId)?.name} · {ledger.categories.find(c=>c.id===m.categoryId)?.name}</p></div><strong className={(m.kind==="income")!==Boolean(m.reversalOf)?"text-emerald-700":"text-red-700"}>{(m.kind==="income")!==Boolean(m.reversalOf)?"+":"−"} {money(m.cents)}</strong></article>)}
      {report.movements.length>20 && <div className="flex flex-wrap items-center gap-2"><AdminButton variant="secondary" disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}>Anterior</AdminButton><span className="text-sm">Página {page+1} de {Math.ceil(report.movements.length/20)}</span><AdminButton variant="secondary" disabled={(page+1)*20>=report.movements.length} onClick={()=>setPage(p=>p+1)}>Próxima</AdminButton></div>}
    </section>}
    </div>
  </AdminPageShell>;
}
