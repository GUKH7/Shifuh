import { normalizeCustomerPhone } from "../clients/customer-hub";
import { salesCents } from "./metrics";
import type { CommercialAction } from "../commercial-actions/rules";

export const RFM_WINDOW_DAYS = 180;
const DAY = 86_400_000;
export const RFM_SEGMENTS = ["vip", "loyal", "developing", "single", "at-risk", "dormant"] as const;
export type RfmSegment = typeof RFM_SEGMENTS[number];
export const RFM_LABELS: Record<RfmSegment, string> = {
  vip: "VIP", loyal: "Recorrentes", developing: "Em desenvolvimento",
  single: "Compra única", "at-risk": "Em risco", dormant: "Adormecidos",
};
export type RfmOrder = { id: string; customer_phone: string | null; status: string | null; is_test: boolean | null; total: number | string | null; created_at: string };
export type RfmProfile = {
  key: string; recency: number; frequency: number; monetary: number;
  r: number; f: number; m: number; segment: RfmSegment;
};
export function rfmBounds(now: number) {
  return { start: new Date(now - RFM_WINDOW_DAYS * DAY).toISOString(), end: new Date(now).toISOString() };
}

export function buildRfmProfiles(orders: readonly RfmOrder[], now: number, complete: boolean): RfmProfile[] {
  if (!complete || !Number.isFinite(now)) return [];
  const grouped = new Map<string, { last: number; frequency: number; cents: number }>();
  const seen = new Set<string>();
  for (const order of orders) {
    if (order.status !== "done" || order.is_test !== false) continue;
    const date = Date.parse(order.created_at);
    if (!Number.isFinite(date) || date < now - RFM_WINDOW_DAYS * DAY || date > now) continue;
    const phone = normalizeCustomerPhone(order.customer_phone);
    // Exclude obvious placeholders as well as missing/invalid identities.
    if (!phone || /^([0-9])\1+$/.test(phone)) continue;
    if (!order.id || seen.has(order.id)) return [];
    seen.add(order.id);
    const group = grouped.get(phone) ?? { last: date, frequency: 0, cents: 0 };
    group.last = Math.max(group.last, date);
    group.frequency++;
    group.cents += salesCents(order.total);
    grouped.set(phone, group);
  }
  return Array.from(grouped, ([key, group]) => {
    const recency = Math.floor((now - group.last) / DAY);
    const frequency = group.frequency;
    const monetary = group.cents / 100;
    const r = recency < 7 ? 5 : recency < 15 ? 4 : recency < 30 ? 3 : recency < 60 ? 2 : 1;
    const f = frequency >= 8 ? 5 : frequency >= 5 ? 4 : frequency >= 3 ? 3 : frequency >= 2 ? 2 : 1;
    const m = monetary >= 350 ? 5 : monetary >= 200 ? 4 : monetary >= 100 ? 3 : monetary >= 50 ? 2 : 1;
    const segment: RfmSegment = recency >= 90 ? "dormant"
      : recency >= 30 ? "at-risk"
      : frequency >= 5 && monetary >= 200 ? "vip"
      : frequency >= 3 ? "loyal"
      : frequency >= 2 ? "developing" : "single";
    return { key, recency, frequency, monetary, r, f, m, segment };
  });
}
export function summarizeRfm(profiles: readonly RfmProfile[]) {
  const counts: Record<RfmSegment, number> = {vip:0, loyal:0, developing:0, single:0, "at-risk":0, dormant:0};
  for (const profile of profiles) counts[profile.segment]++;
  return counts;
}
export function getRfmActions(profiles: readonly RfmProfile[], complete: boolean): CommercialAction[] {
  if (!complete || profiles.length < 5) return [];
  const counts = summarizeRfm(profiles);
  const actions: CommercialAction[] = [];
  if (counts.vip > 0) actions.push({id:"rfm-vip",title:"Valorize seus clientes VIP",description:`${counts.vip} cliente(s) compraram recentemente, com pelo menos 5 compras e R$ 200 em vendas concluídas nos últimos 180 dias. Avalie benefícios de fidelidade antes de oferecer descontos.`,href:"/admin/clients?rfm=vip",priority:"suggestion",cta:"Ver clientes VIP"});
  if (counts["at-risk"] > 0) actions.push({id:"rfm-risk",title:"Recupere clientes em risco",description:`${counts["at-risk"]} cliente(s) identificados compraram pela última vez há 30 a 89 dias. Avalie ações de reativação individuais, respeitando as preferências de contato.`,href:"/admin/clients?rfm=at-risk",priority:"medium",cta:"Ver clientes em risco"});
  if (counts.dormant > 0) actions.push({id:"rfm-dormant",title:"Avalie clientes adormecidos",description:`${counts.dormant} cliente(s) identificados não compram há pelo menos 90 dias, dentro da janela analisada. Avalie se uma ação de retorno faz sentido.`,href:"/admin/clients?rfm=dormant",priority:"suggestion",cta:"Ver clientes adormecidos"});
  if (counts.single >= 3) actions.push({id:"rfm-second",title:"Incentive a segunda compra",description:`${counts.single} cliente(s) recentes têm uma única compra observada nos últimos 180 dias. Avalie incentivar a recorrência; isso não significa que sejam novos clientes.`,href:"/admin/clients?rfm=single",priority:"suggestion",cta:"Ver clientes"});
  return actions;
}
