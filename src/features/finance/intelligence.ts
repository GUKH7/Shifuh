export type HistoryMonth={month:string;revenue:number;expenses:number;result:number;margin:number|null};
export type DueBill={id:string;ruleId:string;month:string;due:string;description:string;kind:"income"|"expense";nature:"fixed"|"variable"|"occasional";estimate:number;actual:number|null;settled:boolean;paid?:number};
const DAY=86400000;
const validMoney=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=1_000_000_000_000;
function dateMs(date:string){const t=Date.parse(date+"T00:00:00Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)throw new Error("Data inválida.");return t;}
function monthIndex(month:string){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Competência inválida.");const [y,m]=month.split("-").map(Number);return y*12+m-1;}
export function historyForecast(closings:readonly HistoryMonth[],month:string,salesToDate:number){
  if(!validMoney(salesToDate))throw new Error("Vendas inválidas.");
  const current=monthIndex(month),seen=new Set<string>();
  const past=closings.filter(c=>monthIndex(c.month)<current).sort((a,b)=>a.month.localeCompare(b.month));
  for(const c of past){if(seen.has(c.month)||!validMoney(c.revenue)||!validMoney(c.expenses)||c.result!==c.revenue-c.expenses)throw new Error("Histórico inconsistente.");seen.add(c.month);}
  const trend=past.map(c=>({...c,margin:c.revenue?100*c.result/c.revenue:null}));
  const recent=trend.slice(-3);
  const ready=recent.length>=2&&recent.every((c,i)=>monthIndex(c.month)===current-recent.length+i);
  if(!ready)return {trend,months:recent.length,forecast:null};
  const revenue=Math.max(salesToDate,Math.round(recent.reduce((s,c)=>s+c.revenue,0)/recent.length));
  const expenses=Math.round(recent.reduce((s,c)=>s+c.expenses,0)/recent.length);
  return {trend,months:recent.length,forecast:{revenue,expenses,result:revenue-expenses,margin:revenue?100*(revenue-expenses)/revenue:null}};
}
export function expenseAnomalies(current:readonly DueBill[],past:readonly DueBill[],closedMonths:readonly string[]){
  const closed=new Set(closedMonths);
  return current.filter(b=>b.kind==="expense"&&b.nature!=="occasional"&&b.actual!==null).flatMap(b=>{
    const prior=past.filter(p=>p.ruleId===b.ruleId&&p.kind==="expense"&&p.actual!==null&&closed.has(p.month)&&monthIndex(p.month)<monthIndex(b.month));
    if(new Set(prior.map(p=>p.month)).size!==prior.length||prior.length<2)return [];
    const baseline=Math.round(prior.reduce((s,p)=>s+(p.actual??0),0)/prior.length),actual=b.actual??0;
    if(baseline<=0||actual-baseline<5000||actual<baseline*1.25)return [];
    return [{id:b.id,description:b.description,actual,baseline,increase:actual-baseline,percent:100*(actual-baseline)/baseline}];
  }).sort((a,b)=>b.increase-a.increase||a.id.localeCompare(b.id));
}
export function pendingBills(bills:readonly DueBill[],asOf:string,end:string){
  const start=dateMs(asOf),limit=dateMs(end);if(limit<start)throw new Error("Horizonte inválido.");
  const seen=new Set<string>();
  return bills.flatMap(b=>{
    if(seen.has(b.id))throw new Error("Conta duplicada.");seen.add(b.id);
    const due=dateMs(b.due),amount=(b.actual??b.estimate)-(b.paid??(b.settled?(b.actual??0):0));
    if(!validMoney(b.actual??b.estimate)||!validMoney(amount))throw new Error("Saldo pendente inválido.");
    if(b.settled||amount===0||due>limit)return [];
    return [{id:b.id,description:b.description,kind:b.kind,due:b.due,date:due<start?asOf:b.due,amount,estimated:b.actual===null,overdue:due<start}];
  }).sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
}
export function cashRisk(bills:readonly DueBill[],asOf:string,horizon:number,maxDate:string,balance:number,lastMovementDate:string|null){
  if(!Number.isSafeInteger(balance)||!Number.isInteger(horizon)||horizon<1||horizon>30)throw new Error("Premissas de caixa inválidas.");
  const start=dateMs(asOf),max=dateMs(maxDate);if(start>max||lastMovementDate&&dateMs(lastMovementDate)>start)throw new Error("A referência deve incluir todas as movimentações registradas.");
  const end=new Date(Math.min(start+(horizon-1)*DAY,max)).toISOString().slice(0,10),pending=pendingBills(bills,asOf,end);
  let expected=balance,conservative=balance,minExpected=balance,minConservative=balance,firstRisk:string|null=balance<0?asOf:null;
  const series=[];
  for(let t=start;t<=dateMs(end);t+=DAY){
    const date=new Date(t).toISOString().slice(0,10),rows=pending.filter(p=>p.date===date);
    const pay=rows.filter(p=>p.kind==="expense").reduce((s,p)=>s+p.amount,0),receive=rows.filter(p=>p.kind==="income"&&!p.estimated).reduce((s,p)=>s+p.amount,0);
    expected-=pay;conservative-=pay;minExpected=Math.min(minExpected,expected);minConservative=Math.min(minConservative,conservative);
    if(conservative<0&&firstRisk===null)firstRisk=date;
    expected+=receive;series.push({date,pay,receive,expected,conservative});
  }
  return {end,pending,series,minExpected,minConservative,expected,conservative,firstRisk};
}
export function scenario(revenue:number,fixed:number,variable:number,salesChange:number,variableChange:number){
  if(![revenue,fixed,variable].every(validMoney)||![salesChange,variableChange].every(n=>Number.isFinite(n)&&n>=-100&&n<=100))throw new Error("Cenário inválido.");
  const sales=Math.round(revenue*(1+salesChange/100)),cost=Math.round(variable*(1+variableChange/100)),expenses=fixed+cost,result=sales-expenses;
  return {revenue:sales,expenses,result,margin:sales?100*result/sales:null};
}
export function recommendations(history:ReturnType<typeof historyForecast>,anomalies:ReturnType<typeof expenseAnomalies>,risk:ReturnType<typeof cashRisk>|null,projectedMargin:number|null,targetMargin:number){
  const result:string[]=[];
  if(risk&&risk.minConservative<0)result.push("Revise os vencimentos e confirme os repasses: pode faltar caixa sem novos recebimentos.");
  if(anomalies.length)result.push("Confira as contas com aumento frente ao histórico antes de renovar o orçamento.");
  if(projectedMargin!==null&&projectedMargin<targetMargin)result.push("A margem projetada está abaixo da meta. Revise despesas e metas de vendas sem presumir cortes viáveis.");
  if(!history.forecast)result.push("Feche pelo menos dois meses consecutivos para habilitar a previsão histórica.");
  return result;
}
