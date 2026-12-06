// Wire adapter only: database remains the authority for persisted relationships.
export type WireBill = { id: string; actual: number | null; paid?: number; locked?: boolean; settled: boolean };
export function normalizeBills<T extends WireBill>(rows: readonly T[]) {
  if (rows.length > 900) throw new Error("Limite de contas locais excedido.");
  const seen = new Set<string>();
  return rows.map(bill => {
    if (!bill.id || seen.has(bill.id)) throw new Error("Conta local duplicada ou inválida.");
    seen.add(bill.id);
    const paid = bill.paid ?? 0;
    if (!Number.isSafeInteger(paid) || paid < 0 || paid > (bill.actual ?? 0) || (bill.actual !== null && (!Number.isSafeInteger(bill.actual) || bill.actual < 0)) || (bill.settled && (bill.actual === null || paid !== bill.actual))) throw new Error("Liquidação local inconsistente.");
    return { ...bill, paid, locked: bill.locked ?? false };
  });
}
