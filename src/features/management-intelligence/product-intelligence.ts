import type { CommercialAction, CommercialInput } from "../commercial-actions/rules";

const DAY = 86_400_000;
const TZ = "America/Sao_Paulo";
const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const localHour = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export type ProductOrder = { id: string; status: string; is_test: boolean | null; created_at: string; order_items: {product_name: string | null; quantity: number | null}[] | null };
export type ProductTrend = {id:string; name:string; current:number; previous:number; change:number | null};
export type DemandPoint = {label:string; current:number; previous:number};
export type Combo = {first:string; second:string; count:number; support:number; confidence:number; lift:number};
export type ProductAnalysis = {
  orderCount:number; previousCount:number; itemCoverage:number; catalogComplete:boolean;
  trends:ProductTrend[]; days:DemandPoint[]; hours:DemandPoint[]; combos:Combo[];
  actions:CommercialAction[]; combosComplete:boolean;
};
function dateKey(time:number) {
  const parts = localDate.formatToParts(time);
  return ["year","month","day"].map(type=>parts.find(p=>p.type===type)?.value).join("-");
}
// Calendar dates represented as UTC ordinals. SQL boundaries use Sao Paulo's
// UTC-03:00 offset for the contemporary 56-day analysis window.
export function productBounds(now:number) {
  const today = Date.parse(dateKey(now)+"T00:00:00Z");
  const iso = (ordinal:number) => new Date(ordinal+3*3_600_000).toISOString();
  return {start:iso(today-56*DAY), split:iso(today-28*DAY), end:iso(today)};
}
function nameKey(name:string|null) {
  return (name ?? "").normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("pt-BR");
}
function orderDate(time:number) { return new Date(dateKey(time)+"T00:00:00Z").getUTCDay(); }
function hourIndex(time:number) { return Math.floor(Number(localHour.format(time))/3); }

export function analyzeProducts(orders:readonly ProductOrder[], input:Pick<CommercialInput,"products"|"categories">, now:number, complete:boolean, catalogComplete:boolean):ProductAnalysis|null {
  if (!complete || !Number.isFinite(now)) return null;
  const bounds=productBounds(now);
  const start=Date.parse(bounds.start), split=Date.parse(bounds.split), end=Date.parse(bounds.end);
  const days=WEEKDAYS.map(label=>({label,current:0,previous:0}));
  const hours=Array.from({length:8},(_,i)=>({label:String(i*3).padStart(2,"0")+"h–"+String((i+1)*3).padStart(2,"0")+"h",current:0,previous:0}));
  const activeCategories=new Set(input.categories.filter(c=>c.is_active===true && nameKey(c.name)).map(c=>c.id));
  const names=new Map<string, typeof input.products>();
  for(const p of input.products) {
    const key=nameKey(p.name);
    if(key) names.set(key,[...(names.get(key)??[]),p]);
  }
  const catalog=new Map<string,{id:string;name:string}>();
  if(catalogComplete) for(const [key,products] of names) {
    const p=products[0];
    if(products.length===1 && p.is_active===true && activeCategories.has(p.category_id??"") && typeof p.price==="number" && Number.isFinite(p.price) && p.price>=0) catalog.set(key,{id:p.id,name:p.name!.trim()});
  }
  const quantities=new Map<string,{current:number;previous:number}>();
  const presence=new Map<string,number>();
  const pairs=new Map<string,number>();
  const seen=new Set<string>();
  let orderCount=0, previousCount=0, currentWithItems=0, previousWithItems=0, combosComplete=true;
  for(const order of orders) {
    if(order.status!=="done" || order.is_test!==false) continue;
    const time=Date.parse(order.created_at);
    if(!Number.isFinite(time)) return null;
    if(time<start || time>=end) continue;
    if(!order.id || seen.has(order.id)) return null;
    seen.add(order.id);
    const period=time>=split?"current":"previous";
    if(period==="current") orderCount++; else previousCount++;
    days[orderDate(time)][period]++;
    hours[hourIndex(time)][period]++;
    const validItems=(order.order_items??[]).filter(i=>nameKey(i.product_name) && Number.isSafeInteger(i.quantity) && Number(i.quantity)>0);
    if(validItems.length===0 || validItems.length!==(order.order_items??[]).length) continue;
    if(period==="current") currentWithItems++; else previousWithItems++;
    const unique=new Set<string>();
    for(const item of validItems) {
      const product=catalog.get(nameKey(item.product_name));
      if(!product) continue;
      const key=product.id;
      const q=quantities.get(key)??{current:0,previous:0};
      q[period]+=Number(item.quantity);
      quantities.set(key,q);
      unique.add(key);
    }
    if(period!=="current") continue;
    const keys=[...unique].sort();
    for(const key of keys) presence.set(key,(presence.get(key)??0)+1);
    if(keys.length>30) {combosComplete=false;continue;}
    for(let i=0;i<keys.length;i++) for(let j=i+1;j<keys.length;j++) {
      const pair=JSON.stringify([keys[i],keys[j]]);
      if(!pairs.has(pair) && pairs.size>=100_000) {combosComplete=false;continue;}
      pairs.set(pair,(pairs.get(pair)??0)+1);
    }
  }
  const coverageCurrent=orderCount?currentWithItems/orderCount:0;
  const coveragePrevious=previousCount?previousWithItems/previousCount:0;
  const itemCoverage=Math.min(coverageCurrent,coveragePrevious);
  // Product comparisons require both periods to have complete item data.
  const productsReady=catalogComplete && itemCoverage===1;
  const trends:ProductTrend[]=productsReady?[...catalog.values()].map(p=>{
    const q=quantities.get(p.id)??{current:0,previous:0};
    return {...p,...q,change:q.previous?(q.current-q.previous)/q.previous:null};
  }).filter(p=>p.current>0||p.previous>0).sort((a,b)=>b.current-a.current||a.id.localeCompare(b.id)):[];
  const byId=new Map([...catalog.values()].map(p=>[p.id,p.name]));
  const combos:Combo[]=[];
  if(catalogComplete && coverageCurrent===1 && combosComplete && orderCount>=30) {
    for(const [pair,count] of pairs) {
      const [first,second]=JSON.parse(pair) as [string,string];
      const n1=presence.get(first)??0,n2=presence.get(second)??0;
      const support=count/orderCount, confidence=count/Math.min(n1,n2), lift=count*orderCount/(n1*n2);
      if(count>=5 && support>=0.05 && lift>=1.2) combos.push({first:byId.get(first)!,second:byId.get(second)!,count,support,confidence,lift});
    }
  }
  combos.sort((a,b)=>b.count-a.count||b.lift-a.lift||a.first.localeCompare(b.first)||a.second.localeCompare(b.second));
  const actions:CommercialAction[]=[];
  if(orderCount>=30 && previousCount>=30) {
    const decline=trends.filter(p=>p.previous>=10 && p.change!==null && p.change<=-0.2).sort((a,b)=>(a.change??0)-(b.change??0)||a.id.localeCompare(b.id))[0];
    if(decline) actions.push({id:"product-decline",title:"Revise produto com queda de vendas",description:`${decline.name}: ${decline.previous} → ${decline.current} unidades em 28 dias comparáveis. Confira disponibilidade, preço e contexto antes de promover.`,href:"/admin/menu",priority:"medium",cta:"Revisar cardápio"});
    const growth=trends.filter(p=>p.previous>=10 && p.change!==null && p.change>=0.2).sort((a,b)=>(b.change??0)-(a.change??0)||a.id.localeCompare(b.id))[0];
    if(growth) actions.push({id:"product-growth",title:"Avalie produto em crescimento",description:`${growth.name}: ${growth.previous} → ${growth.current} unidades. Avalie capacidade e destaque, sem presumir lucro.`,href:"/admin/menu",priority:"suggestion",cta:"Ver cardápio"});
    const lowDay=days.filter(p=>p.current>0 && p.previous>=8 && p.current<=p.previous*0.7).sort((a,b)=>a.current/a.previous-b.current/b.previous)[0];
    if(lowDay) actions.push({id:"demand-day",title:"Avalie demanda por dia da semana",description:`${lowDay.label}: ${lowDay.current} pedidos concluídos contra ${lowDay.previous} nos 28 dias anteriores. Confirme dias de funcionamento antes de planejar uma ação.`,href:"/admin/promotions",priority:"suggestion",cta:"Planejar campanha"});
    const lowHour=hours.filter(p=>p.current>0 && p.previous>=8 && p.current<=p.previous*0.7).sort((a,b)=>a.current/a.previous-b.current/b.previous)[0];
    if(lowHour) actions.push({id:"demand-hour",title:"Avalie faixa de menor demanda",description:`${lowHour.label}: ${lowHour.current} pedidos concluídos contra ${lowHour.previous}. Confira horário de funcionamento, capacidade e margem antes de oferecer descontos.`,href:"/admin/promotions",priority:"suggestion",cta:"Planejar campanha"});
  }
  const best=combos[0];
  if(best) actions.push({id:"basket-combo",title:"Avalie uma combinação de produtos",description:`${best.first} + ${best.second}: juntos em ${best.count} pedidos, ${(best.support*100).toFixed(1)}% das compras concluídas recentes. Associação observada, não garantia de incremento ou margem.`,href:"/admin/promotions",priority:"suggestion",cta:"Planejar combo"});
  return {orderCount,previousCount,itemCoverage,catalogComplete,trends,days,hours,combos:combos.slice(0,5),actions,combosComplete:combosComplete&&coverageCurrent===1&&catalogComplete};
}
