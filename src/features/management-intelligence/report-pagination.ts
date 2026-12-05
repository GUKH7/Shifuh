export type ReportRow = { id: string; created_at: string };
export type ReportPage<T> = { data: readonly T[] | null; count?: number | null; error: unknown };
export type ReportPageRequest = { after: string | null; limit: number; count: boolean };
export const REPORT_PAGE_SIZE = 500;
export const REPORT_MAX_ROWS = 50_000;

// Keyset pagination over immutable UUID, exact initial count and terminal read.
// No partial result is returned on errors or detected inconsistent counts.
export async function readReportRows<T extends ReportRow>(
  fetchPage: (request: ReportPageRequest) => PromiseLike<ReportPage<T>>,
  options: { maxRows?: number; isCanceled?: () => boolean } = {},
): Promise<T[]> {
  const maxRows = options.maxRows ?? REPORT_MAX_ROWS;
  const rows: T[] = [];
  let after: string | null = null;
  let expected: number | null = null;
  for (;;) {
    if (options.isCanceled?.()) throw new Error("Consulta cancelada.");
    const page = await fetchPage({ after, limit: REPORT_PAGE_SIZE, count: after === null });
    if (options.isCanceled?.()) throw new Error("Consulta cancelada.");
    if (page.error || !Array.isArray(page.data)) throw new Error("Não foi possível consultar todos os pedidos.");
    if (expected === null) {
      if (typeof page.count !== "number" || !Number.isSafeInteger(page.count) || page.count < 0) throw new Error("Não foi possível confirmar a quantidade de pedidos.");
      expected = page.count;
      if (expected > maxRows) throw new Error("O período contém pedidos demais. Selecione um intervalo menor.");
    }
    if (page.data.length > REPORT_PAGE_SIZE) throw new Error("Resposta de pedidos inválida.");
    if (page.data.length === 0) {
      if (rows.length !== expected) throw new Error("Os pedidos mudaram durante a consulta. Atualize o relatório.");
      return rows.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id));
    }
    for (const row of page.data) {
      if (typeof row.id !== "string" || !row.id || (after !== null && row.id <= after)) throw new Error("Pedidos repetidos ou fora de ordem.");
      if (!Number.isFinite(Date.parse(row.created_at))) throw new Error("Data de pedido inválida.");
      after = row.id;
      rows.push(row);
      if (rows.length > maxRows || rows.length > expected) throw new Error("Os pedidos mudaram durante a consulta. Atualize o relatório.");
    }
  }
}
