export function realMonths(start:string,today:string):string[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error("Período financeiro inválido.");
  const date=Date.parse(today+"T00:00:00Z");
  if (!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==today||start>today.slice(0,7)) throw new Error("Período financeiro inválido.");
  const [year,month]=start.split("-").map(Number);
  const [y,m]=today.slice(0,7).split("-").map(Number);
  const count=(y-year)*12+m-month+2;
  if(count<2||count>24) throw new Error("Limite da janela operacional inicial atingido.");
  return Array.from({length:count},(_,i)=>new Date(Date.UTC(year,month-1+i,1)).toISOString().slice(0,7));
}
export function lastDay(month:string):string {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Competência inválida.");
  const [y,m]=month.split("-").map(Number);
  return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
}
export function canCloseMonth(month:string,today:string):boolean {
  return lastDay(month)<today;
}
export function sourceSales(value:unknown):{cents:number;count:number} {
  if(!value||typeof value!=="object")throw new Error("Faturamento indisponível.");
  const row=value as {cents:number;count:number};
  if(!Number.isSafeInteger(row.cents)||row.cents<0||row.cents>100_000_000||!Number.isSafeInteger(row.count)||row.count<0)throw new Error("Faturamento fora dos limites operacionais.");
  return {cents:row.cents,count:row.count};
}
