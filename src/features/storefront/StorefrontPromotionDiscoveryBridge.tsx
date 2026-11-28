"use client";

import { useEffect, useState } from "react";
import { Sparkles, Star } from "lucide-react";
import type { StorefrontPromotionSummaryItem } from "@/lib/promotions/storefront-promotion-summary";

export function useStorefrontPromotions(slug: string) {
  const [result, setResult] = useState<{ slug: string; promotions: StorefrontPromotionSummaryItem[] } | null>(null);
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    fetch("/api/storefront/promotions/summary?slug="+encodeURIComponent(slug), {credentials:"same-origin",signal:controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error("promotion-summary:"+response.status);
        const payload = await response.json();
        if (!controller.signal.aborted) setResult({slug,promotions:Array.isArray(payload?.promotions)?payload.promotions:[]});
      })
      .catch(() => { if (!controller.signal.aborted) setResult({slug,promotions:[]}); });
    return () => controller.abort();
  }, [slug]);
  return result?.slug === slug ? result.promotions : [];
}
export default function StorefrontPromotionDiscoveryBridge({ promotions, color }: {promotions:StorefrontPromotionSummaryItem[];color:string}) {
  if (!promotions.length) return null;
  return (
    <section aria-label="Promoções da loja" className="border-b border-gray-100 bg-white">
      <div className="mx-auto w-full max-w-5xl px-2.5 py-3 sm:px-6 sm:py-3.5">
        <div className="overflow-hidden rounded-2xl border border-orange-100 bg-[#fff8f3] shadow-[0_8px_24px_rgba(17,16,15,0.035)]">
          {promotions.map((promotion, index) => {
            const Icon = promotion.kind === "loyalty" ? Star : Sparkles;
            return (
              <article
                key={`${promotion.kind}-${promotion.title}`}
                className={`flex items-start gap-3 px-3.5 py-3 sm:px-4 ${
                  index > 0 ? "border-t border-orange-100" : ""
                }`}
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-gray-800 shadow-sm ring-1 ring-orange-100">
                  <Icon size={16} aria-hidden="true" style={{color}} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-black uppercase tracking-[0.1em] text-gray-800">
                    {promotion.title}
                  </p>
                  <p className="mt-0.5 text-sm font-bold leading-5 text-gray-800">
                    {promotion.message}
                  </p>
                  {promotion.detail ? (
                    <p className="mt-0.5 text-xs font-medium leading-4 text-gray-500">
                      {promotion.detail}
                    </p>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
