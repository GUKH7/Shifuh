import { summarizeSales, type SalesOrder } from "./metrics";

export function getSalesInsights(rows: readonly (SalesOrder & { created_at: string })[], now: number, complete: boolean) {
  if (!complete || !Number.isFinite(now)) return [];
  const day = 86_400_000;
  const recent = rows.filter(row => { const t = Date.parse(row.created_at); return t >= now - 30 * day && t <= now; });
  const previous = rows.filter(row => { const t = Date.parse(row.created_at); return t >= now - 60 * day && t < now - 30 * day; });
  const current = summarizeSales(recent);
  const before = summarizeSales(previous);
  const results: { id: string; title: string; description: string; href: string; priority: "medium" | "suggestion"; cta: string }[] = [];
  if (current.completed + current.canceled >= 20 && current.cancellationRate >= 0.1) {
    results.push({id:"cancel-rate",title:"Revise os cancelamentos",description:`${current.canceled} pedidos cancelados entre ${current.completed + current.canceled} encerrados nos últimos 30 dias. Investigue as causas antes de alterar a operação.`,href:"/admin/history",priority:"medium",cta:"Ver histórico"});
  }
  if (before.completed >= 20 && current.revenue <= before.revenue * 0.85 && before.revenue > 0) {
    results.push({id:"sales-decline",title:"Avalie a queda de vendas",description:`Vendas concluídas caíram ${Math.round((1-current.revenue/before.revenue)*100)}% em relação aos 30 dias anteriores. Consulte o histórico e planeje uma ação de recuperação.`,href:"/admin/clients",priority:"medium",cta:"Consultar clientes"});
  }
  if (before.completed >= 20 && current.completed >= 20 && before.ticket > 0 && current.ticket <= before.ticket * 0.9) {
    results.push({id:"ticket-decline",title:"Avalie o ticket médio",description:"O ticket médio das vendas concluídas caiu pelo menos 10% frente aos 30 dias anteriores. Avalie combos e complementos, sem presumir aumento de margem.",href:"/admin/menu",priority:"suggestion",cta:"Consultar cardápio"});
  }
  return results;
}
