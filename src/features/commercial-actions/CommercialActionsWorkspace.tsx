"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { ArrowRight, Lightbulb, RefreshCw } from "lucide-react";
import { AdminPageHeader, AdminPageShell } from "@/components/ui/admin-primitives";
import { AdminErrorState, AdminPageSkeleton } from "@/components/ui/admin-page-states";
import { getCurrentRestaurant } from "@/lib/supabase/restaurant";
import { getCommercialActions, type CommercialAction, type CommercialInput } from "./rules";
import { getSalesInsights } from "@/features/management-intelligence/insights";
import { getRfmActions } from "@/features/management-intelligence/rfm";
import { loadRfmProfiles } from "@/features/management-intelligence/rfm-query";
import { loadProductAnalysis } from "@/features/management-intelligence/product-query";
import type { ProductAnalysis } from "@/features/management-intelligence/product-intelligence";
import ProductIntelligencePanel from "./ProductIntelligencePanel";

export default function CommercialActionsWorkspace() {
  const router = useRouter();
  const [actions, setActions] = useState<CommercialAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [salesNotice, setSalesNotice] = useState("");
  const [productAnalysis, setProductAnalysis] = useState<ProductAnalysis | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    setSalesNotice("");
    setProductAnalysis(null);
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !key) throw new Error("Conexão com o Supabase não configurada.");
      const client = createBrowserClient(url, key);
      const { restaurant, user, error: contextError } = await getCurrentRestaurant(client);
      if (!user) { router.replace("/admin/login"); return; }
      if (contextError) throw new Error("Não foi possível validar o acesso à loja.");
      if (!restaurant) { router.replace("/admin/setup"); return; }
      const [categories, products] = await Promise.all([
        client.from("categories").select("id,name,is_active", { count: "exact" }).eq("restaurant_id", restaurant.id),
        client.from("products").select("id,name,is_active,category_id,price", { count: "exact" }).eq("restaurant_id", restaurant.id),
      ]);
      if (categories.error || products.error) throw new Error("Não foi possível consultar o cardápio.");
      const input: CommercialInput = {
        restaurant,
        categories: categories.data ?? [],
        products: products.data ?? [],
      };
      const now = Date.now();
      const sales: Array<{id: string; status: string; total: number; created_at: string; is_test: boolean}> = [];
      let complete = false;
      const maxRows = 15000;
      const pageSize = 500;
      for (let offset = 0; offset < maxRows; offset += pageSize) {
        const { data, error: salesError } = await client.from("orders").select("id,status,total,created_at,is_test")
          .eq("restaurant_id", restaurant.id).eq("is_test", false)
          .gte("created_at", new Date(now - 60 * 86_400_000).toISOString())
          .lte("created_at", new Date(now).toISOString())
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (salesError || !Array.isArray(data)) break;
        sales.push(...data);
        if (data.length < pageSize) { complete = true; break; }
      }
      if (new Set(sales.map(row => row.id)).size !== sales.length) complete = false;
      if (!complete) setSalesNotice("Análise de vendas indisponível ou parcial. As recomendações de catálogo continuam disponíveis.");
      const catalogComplete = categories.count !== null && categories.count === input.categories.length && products.count !== null && products.count === input.products.length;
      const [rfm, analysis] = await Promise.all([
        loadRfmProfiles(client, restaurant.id, now).catch(() => null),
        loadProductAnalysis(client, restaurant.id, input, now, catalogComplete).catch(() => null),
      ]);
      setProductAnalysis(analysis);
      if (analysis === null) setSalesNotice(previous => [previous, "Análise de produtos e demanda indisponível; demais recomendações continuam disponíveis."].filter(Boolean).join(" "));
      if (rfm === null) setSalesNotice(previous => [previous, "Análise de clientes RFM indisponível; as demais recomendações continuam disponíveis."].filter(Boolean).join(" "));
      setActions([...getCommercialActions(input), ...getSalesInsights(sales, now, complete), ...getRfmActions(rfm ?? [], rfm !== null), ...(analysis?.actions ?? [])]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao consultar oportunidades.");
    } finally { setLoading(false); }
  }, [router]);

  useEffect(() => { void reload(); }, [reload]);
  if (loading) return <AdminPageSkeleton ariaLabel="Carregando oportunidades comerciais" metrics={3} />;
  if (error) return <AdminErrorState title="Não foi possível carregar as oportunidades" description={error} onRetry={() => void reload()} />;

  const urgent = actions.filter(action => action.priority !== "suggestion");
  const suggestions = actions.filter(action => action.priority === "suggestion");

  return (
    <AdminPageShell className="space-y-6 pb-24">
      <AdminPageHeader title="Ações comerciais" description="Oportunidades práticas para revisar sua loja e planejar vendas, sem alterações automáticas." icon={<Lightbulb size={22}/>}
        action={<button type="button" onClick={() => void reload()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[var(--line)] px-4 text-sm font-bold sm:w-auto"><RefreshCw size={16}/> Atualizar</button>}/>
      {salesNotice ? <p role="status" className="text-sm text-amber-800">{salesNotice}</p> : null}
      {productAnalysis ? <ProductIntelligencePanel analysis={productAnalysis}/> : null}
      <section aria-labelledby="commercial-priority-title" className="space-y-3">
        <h2 id="commercial-priority-title" className="text-lg font-black text-gray-950">Pontos de atenção</h2>
        {urgent.length === 0 ? <div className="surface-card rounded-[24px] p-5 text-sm text-gray-600" role="status">Nenhuma pendência identificada com os dados consultados. Confira as ideias abaixo para continuar evoluindo suas vendas.</div> : null}
        <div className="grid gap-3 lg:grid-cols-2">
          {urgent.map(action => <ActionCard key={action.id} action={action}/>)}
        </div>
      </section>
      <section aria-labelledby="commercial-ideas-title" className="space-y-3">
        <h2 id="commercial-ideas-title" className="text-lg font-black text-gray-950">Ideias para vender mais</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {suggestions.map(action => <ActionCard key={action.id} action={action}/>)}
        </div>
      </section>
      <p className="text-xs leading-5 text-gray-500">As recomendações são orientativas e usam somente dados disponíveis da sua loja. Não comprovam vendas futuras nem ativam campanhas, cupons ou mensagens.</p>
    </AdminPageShell>
  );
}

function ActionCard({action}: {action: CommercialAction}) {
  return (
    <article className="surface-card flex min-w-0 flex-col gap-3 rounded-[24px] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 text-base font-black text-gray-950">{action.title}</h3>
        {action.priority === "high" ? <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">Prioritário</span> : null}
      </div>
      <p className="flex-1 text-sm leading-6 text-gray-600">{action.description}</p>
      <Link href={action.href} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--brand)] px-4 text-sm font-bold text-white sm:w-fit">
        {action.cta} <ArrowRight size={16}/>
      </Link>
    </article>
  );
}
