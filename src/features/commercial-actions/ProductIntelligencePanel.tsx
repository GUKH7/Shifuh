import type { ProductAnalysis } from "@/features/management-intelligence/product-intelligence";

function percent(value:number) { return (value*100).toLocaleString("pt-BR",{maximumFractionDigits:1})+"%"; }
function DemandTable({title,rows}:{title:string;rows:ProductAnalysis["days"]}) {
  return <div className="min-w-0">
    <h3 className="mb-2 text-sm font-black text-gray-950">{title}</h3>
    <table className="w-full text-left text-xs">
      <thead><tr><th className="py-2">Período</th><th>Atual</th><th>Anterior</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.label} className="border-t border-[var(--line)]"><td className="py-2">{row.label}</td><td className="tabular-nums">{row.current}</td><td className="tabular-nums">{row.previous}</td></tr>)}</tbody>
    </table>
  </div>;
}

export default function ProductIntelligencePanel({analysis}:{analysis:ProductAnalysis}) {
  const losses=analysis.trends.filter(p=>p.previous>=10&&p.change!==null&&p.change<0).sort((a,b)=>(a.change??0)-(b.change??0)).slice(0,5);
  const gains=analysis.trends.filter(p=>p.previous>=10&&p.change!==null&&p.change>0).sort((a,b)=>(b.change??0)-(a.change??0)).slice(0,5);
  const trends=[...gains,...losses];
  return <section aria-label="Inteligência de produtos e demanda" className="surface-card space-y-4 rounded-[24px] p-4 sm:p-5">
    <h2 className="text-lg font-black text-gray-950">Inteligência de produtos e demanda</h2>
    <p className="text-xs text-gray-600">28 dias completos contra os 28 anteriores · horário de São Paulo · pedidos concluídos, pela data de criação. Hoje não entra na comparação.</p>
    <p className="text-sm font-bold text-gray-950">{analysis.orderCount} pedidos atuais · {analysis.previousCount} anteriores</p>
    <div className="grid gap-4 md:grid-cols-2"><DemandTable title="Demanda por dia da semana" rows={analysis.days}/><DemandTable title="Demanda por faixa de horário" rows={analysis.hours}/></div>
    <p className="text-xs text-gray-500">Zeros não significam necessariamente falta de demanda: podem indicar loja fechada ou ausência de registros.</p>
    <h3 className="text-sm font-black text-gray-950">Produtos em crescimento e queda</h3>
    {!analysis.catalogComplete||analysis.itemCoverage!==1?<p role="status" className="text-sm text-amber-800">Comparação de produtos indisponível: catálogo ou itens dos pedidos incompletos.</p>:trends.length===0?<p className="text-sm text-gray-600">Sem variação com base mínima de 10 unidades no período anterior.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Produto</th><th>Atual</th><th>Anterior</th><th>Variação</th></tr></thead><tbody>{trends.map(p=><tr key={p.id} className="border-t border-[var(--line)]"><td className="py-2 pr-2">{p.name}</td><td>{p.current}</td><td>{p.previous}</td><td>{percent(p.change??0)}</td></tr>)}</tbody></table></div>}
    <h3 className="text-sm font-black text-gray-950">Oportunidades de combos</h3>
    {!analysis.combosComplete?<p role="status" className="text-sm text-amber-800">Combinações indisponíveis: base incompleta ou limite de complexidade atingido.</p>:analysis.combos.length===0?<p className="text-sm text-gray-600">Nenhuma associação atingiu os critérios mínimos.</p>:<div className="grid gap-2 sm:grid-cols-2">{analysis.combos.map(combo=><article key={JSON.stringify([combo.first,combo.second])} className="rounded-xl border border-[var(--line)] p-3 text-sm"><strong>{combo.first} + {combo.second}</strong><p className="mt-1 text-gray-600">{combo.count} pedidos juntos · {percent(combo.support)} das compras · lift {combo.lift.toFixed(2)}</p></article>)}</div>}
    <p className="text-xs text-gray-500">Produtos reconhecidos somente por nome único no catálogo ativo; renomeações e produtos homônimos podem ficar fora. Associação de compra não comprova causalidade, margem ou resultado de promoção.</p>
  </section>;
}
