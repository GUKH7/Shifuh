export type SalesOrder = { status: string; total: number | string | null; is_test?: boolean | null; external_source?: string | null; address?: { fulfillment_type?: string | null } | null };
export type SalesChannel = "ifood" | "whatsapp" | "storefront" | "counter" | "other";
export const SALES_CHANNEL_LABELS: Record<SalesChannel, string> = { ifood: "iFood", whatsapp: "WhatsApp", storefront: "Site próprio", counter: "Balcão", other: "Não identificado / outros" };

export function salesCents(value: SalesOrder["total"]): number {
  if (value === null) return 0;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : 0;
}
export function isCompletedSale(order: SalesOrder): boolean {
  return order.is_test !== true && order.status === "done";
}
export function summarizeSales(rows: readonly SalesOrder[]) {
  const real = rows.filter(order => order.is_test !== true);
  const completed = real.filter(isCompletedSale);
  const pending = real.filter(order => ["pending", "preparing", "delivering"].includes(order.status));
  const canceled = real.filter(order => order.status === "canceled").length;
  const cents = completed.reduce((sum, order) => sum + salesCents(order.total), 0);
  return { count: real.length, completed: completed.length, canceled, revenue: cents / 100,
    ticket: completed.length ? cents / 100 / completed.length : 0,
    open: pending.length, openValue: pending.reduce((sum, order) => sum + salesCents(order.total), 0) / 100,
    cancellationRate: completed.length + canceled ? canceled / (completed.length + canceled) : 0 };
}
// Acquisition source is independent of delivery / pickup. Missing source is unknown.
export function resolveSalesChannel(order: SalesOrder): SalesChannel {
  const source = String(order.external_source ?? "").trim().toLowerCase();
  if (source.includes("ifood")) return "ifood";
  if (source.includes("whatsapp")) return "whatsapp";
  if (/^(counter|balc[aã]o|pos|pdv)$/.test(source)) return "counter";
  if (/^(site|storefront|store|web|website|online_store)$/.test(source)) return "storefront";
  return "other";
}
export function salesByChannel(rows: readonly SalesOrder[]) {
  return (Object.keys(SALES_CHANNEL_LABELS) as SalesChannel[]).map(channel => ({
    channel, label: SALES_CHANNEL_LABELS[channel],
    ...summarizeSales(rows.filter(order => resolveSalesChannel(order) === channel)),
  })).filter(row => row.count > 0);
}
export function completedSalesValue(order: SalesOrder): number {
  return isCompletedSale(order) ? salesCents(order.total) / 100 : 0;
}
