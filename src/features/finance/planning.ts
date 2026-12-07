export type Nature = "fixed" | "variable" | "occasional";
export type Direction = "income" | "expense";
export type Rule = { id: string; description: string; kind: Direction; nature: Nature; categoryId: string; estimate: number; firstMonth: string; dueDay: number; recurring: boolean };
export type Bill = { id: string; ruleId: string; month: string; due: string; description: string; kind: Direction; nature: Nature; categoryId: string; estimate: number; actual: number | null; settled: boolean; paid?: number; locked?: boolean };
export type Plan = { rules: Rule[]; bills: Bill[] };
export type Assumptions = { budgetRevenue: number; salesToDate: number; elapsedDays: number; operatingDays: number; targetMargin: number; ticketCents: number };
export const MONTHS = ["2026-12", "2027-01", "2027-02"] as const;
const MAX = 100_000_000;
const cents = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= MAX;
function checkMonth(month: string,months:readonly string[]=MONTHS) { if (!months.includes(month)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Mês fora do período financeiro."); }
export function dueDate(month: string, day: number,months:readonly string[]=MONTHS) {
  checkMonth(month,months);
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error("Vencimento inválido.");
  const [year, m] = month.split("-").map(Number);
  return month + "-" + String(Math.min(day, new Date(Date.UTC(year, m, 0)).getUTCDate())).padStart(2, "0");
}
export function addRule(plan: Plan, rule: Rule,months:readonly string[]=MONTHS): Plan {
  checkMonth(rule.firstMonth,months);
  dueDate(rule.firstMonth, rule.dueDay,months);
  const description = rule.description.trim();
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(rule.id) || plan.rules.some(r => r.id === rule.id) || plan.rules.length >= 300 || !description || description.length > 120 || !rule.categoryId || !cents(rule.estimate) || !["income", "expense"].includes(rule.kind) || !["fixed", "variable", "occasional"].includes(rule.nature) || (rule.nature === "occasional" && rule.recurring)) throw new Error("Conta inválida ou duplicada.");
  return { ...plan, rules: [...plan.rules, { ...rule, description }] };
}
export function monthlyBills(plan: Plan, month: string,months:readonly string[]=MONTHS): Bill[] {
  checkMonth(month,months);
  const saved = new Map(plan.bills.map(b => [b.id, b]));
  return plan.rules.filter(r => r.firstMonth === month || (r.recurring && r.firstMonth < month)).map(r => {
    const id = r.id + "-" + month;
    return saved.get(id) ?? { id, ruleId:r.id, month, due:dueDate(month,r.dueDay,months), description:r.description, kind:r.kind, nature:r.nature, categoryId:r.categoryId, estimate:r.estimate, actual:r.kind === "income" || r.nature !== "variable" ? r.estimate : null, settled:false };
  }).sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
}
export function saveBill(plan: Plan, bill: Bill): Plan { return { ...plan, bills: [...plan.bills.filter(b => b.id !== bill.id), bill] }; }
export function confirmBill(plan: Plan, month: string, id: string, actual: number,months:readonly string[]=MONTHS): Plan {
  const bill = monthlyBills(plan,month,months).find(b => b.id === id);
  if (!bill || bill.settled || bill.locked || !cents(actual) || actual < (bill.paid??0)) throw new Error("Conta indisponível ou valor inválido.");
  return saveBill(plan,{...bill,actual,settled:actual===0||actual===(bill.paid??0)});
}
export function settleBill(plan: Plan, month: string, id: string, accountId: string, date: string) {
  const bill = monthlyBills(plan,month).find(b=>b.id===id);
  if (!bill || bill.settled || (bill.paid??0)>0 || bill.actual===null || bill.actual<=0 || !accountId) throw new Error("Confirme o valor da conta antes de liquidar; conta já liquidada ou inválida.");
  const dateMs = Date.parse(date+"T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dateMs) || new Date(dateMs).toISOString().slice(0,10)!==date || date<"2026-12-01" || date>"2027-02-28") throw new Error("Data de liquidação fora da simulação.");
  return { plan:saveBill(plan,{...bill,settled:true}), movement:{id:"bill-"+id,date,accountId,categoryId:bill.categoryId,kind:bill.kind,cents:bill.actual,description:bill.description} };
}
export function projectMonth(bills: readonly Bill[], a: Assumptions) {
  if (![a.budgetRevenue,a.salesToDate,a.ticketCents].every(cents) || !Number.isInteger(a.operatingDays) || a.operatingDays<1 || a.operatingDays>31 || !Number.isInteger(a.elapsedDays) || a.elapsedDays<0 || a.elapsedDays>a.operatingDays || (a.elapsedDays===0&&a.salesToDate>0) || !Number.isFinite(a.targetMargin) || a.targetMargin<0 || a.targetMargin>=100) throw new Error("Premissas de planejamento inválidas.");
  const expenses=bills.filter(b=>b.kind==="expense");
  const budgetExpense=expenses.reduce((s,b)=>s+b.estimate,0);
  const confirmedExpense=expenses.reduce((s,b)=>s+(b.actual??0),0);
  const forecastExpense=expenses.reduce((s,b)=>s+(b.actual??b.estimate),0);
  const outstanding=(kind:Direction)=>bills.filter(b=>b.kind===kind&&!b.settled).reduce((s,b)=>s+Math.max(0,(b.actual??b.estimate)-(b.paid??0)),0);
  const forecastRevenue=a.elapsedDays>0?Math.round(a.salesToDate*a.operatingDays/a.elapsedDays):null;
  const result=forecastRevenue===null?null:forecastRevenue-forecastExpense;
  const margin=forecastRevenue!==null&&forecastRevenue>0?100*(result??0)/forecastRevenue:null;
  const fixed=expenses.filter(b=>b.nature!=="variable").reduce((s,b)=>s+(b.actual??b.estimate),0);
  const variable=forecastExpense-fixed;
  const basis=forecastRevenue??a.budgetRevenue;
  const variableRate=basis>0?variable/basis:null;
  const contribution=variableRate===null?null:1-variableRate;
  const targetContribution=contribution===null?null:contribution-a.targetMargin/100;
  const breakEven=contribution!==null&&contribution>0?Math.ceil(fixed/contribution):null;
  const target=targetContribution!==null&&targetContribution>0?Math.ceil(fixed/targetContribution):null;
  const remainingDays=a.operatingDays-a.elapsedDays;
  const remaining=target===null?null:Math.max(0,target-a.salesToDate);
  const daily=remaining===null||remainingDays===0?null:Math.ceil(remaining/remainingDays);
  const ordersPerDay=daily!==null&&a.ticketCents>0?Math.ceil(daily/a.ticketCents):null;
  return {budgetExpense,confirmedExpense,forecastExpense,forecastRevenue,result,margin,budgetResult:a.budgetRevenue-budgetExpense,payable:outstanding("expense"),receivable:outstanding("income"),unconfirmed:expenses.filter(b=>b.actual===null).length,variableRate,breakEven,target,remaining,daily,ordersPerDay};
}
export function demoPlan(): Plan {
  let plan:Plan={rules:[],bills:[]};
  const rows:Rule[]=[
    {id:"rent",description:"Aluguel fictício",kind:"expense",nature:"fixed",categoryId:"supplies",estimate:300000,firstMonth:"2026-12",dueDay:10,recurring:true},
    {id:"payroll",description:"Salários fictícios",kind:"expense",nature:"fixed",categoryId:"supplies",estimate:1200000,firstMonth:"2026-12",dueDay:5,recurring:true},
    {id:"market",description:"Mercado fictício",kind:"expense",nature:"variable",categoryId:"supplies",estimate:1600000,firstMonth:"2026-12",dueDay:28,recurring:true},
    {id:"energy",description:"Energia fictícia",kind:"expense",nature:"variable",categoryId:"supplies",estimate:150000,firstMonth:"2026-12",dueDay:31,recurring:true},
    {id:"repair",description:"Manutenção fictícia",kind:"expense",nature:"occasional",categoryId:"supplies",estimate:100000,firstMonth:"2026-12",dueDay:18,recurring:false},
    {id:"payout",description:"Repasse fictício",kind:"income",nature:"occasional",categoryId:"sales",estimate:400000,firstMonth:"2026-12",dueDay:15,recurring:false}
  ];
  for(const row of rows) plan=addRule(plan,row);
  return plan;
}
