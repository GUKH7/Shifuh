export type Kind = "income" | "expense";
export type AccountKind = "cash" | "bank" | "platform";
export type Account = { id: string; name: string; kind: AccountKind; openingCents: number };
export type Category = { id: string; name: string; kind: Kind };
export type Movement = { id: string; date: string; accountId: string; categoryId: string; kind: Kind; cents: number; description: string; billId?: string; reversalOf?: string };
export type Ledger = { accounts: Account[]; categories: Category[]; movements: Movement[] };
export const DEMO_START = "2026-12-01";
export const DEMO_END = "2027-02-28";
const MAX_CENTS = 100_000_000;
const MAX_MOVEMENTS = 10_000;
const MAX_LOOKUPS = 100;
const normalize = (s: string) => s.trim().replace(/\s+/g, " ");
const key = (s: string) => normalize(s).toLocaleLowerCase("pt-BR");
export function parseCents(raw: string, allowZero = false): number {
  const value = raw.trim();
  if (!/^\d{1,7}(?:[,.]\d{1,2})?$/.test(value)) throw new Error("Informe um valor com até duas casas decimais, sem separador de milhares.");
  const [whole, fraction = ""] = value.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents > MAX_CENTS || cents < (allowZero ? 0 : 1)) throw new Error("Valor fora do limite permitido na simulação.");
  return cents;
}
function validCents(cents: number, allowZero = false) {
  return Number.isSafeInteger(cents) && cents >= (allowZero ? 0 : 1) && cents <= MAX_CENTS;
}
function validDate(date: string, min=DEMO_START, max=DEMO_END) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const value = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(value) && new Date(value).toISOString().slice(0, 10) === date && date >= min && date <= max;
}
function validId(id: string) { return /^[a-zA-Z0-9_-]{1,80}$/.test(id); }
function label(value: string, max: number) {
  const result = normalize(value);
  if (!result || result.length > max) throw new Error("Preencha uma descrição válida.");
  return result;
}
export function addAccount(ledger: Ledger, input: Account): Ledger {
  if (ledger.accounts.length >= MAX_LOOKUPS || !validId(input.id) || ledger.accounts.some(a => a.id === input.id)) throw new Error("Conta duplicada ou limite atingido.");
  const name = label(input.name, 60);
  if (ledger.accounts.some(a => key(a.name) === key(name))) throw new Error("Já existe uma conta com esse nome.");
  if (!["cash", "bank", "platform"].includes(input.kind) || !validCents(input.openingCents, true)) throw new Error("Conta ou saldo inicial inválido.");
  return { ...ledger, accounts: [...ledger.accounts, { ...input, name }] };
}
export function addCategory(ledger: Ledger, input: Category): Ledger {
  if (ledger.categories.length >= MAX_LOOKUPS || !validId(input.id) || ledger.categories.some(c => c.id === input.id)) throw new Error("Categoria duplicada ou limite atingido.");
  const name = label(input.name, 60);
  if (!["income", "expense"].includes(input.kind) || ledger.categories.some(c => c.kind === input.kind && key(c.name) === key(name))) throw new Error("Categoria inválida ou já existente.");
  return { ...ledger, categories: [...ledger.categories, { ...input, name }] };
}
export function addMovement(ledger: Ledger, input: Movement, min=DEMO_START, max=DEMO_END): Ledger {
  if (ledger.movements.length >= MAX_MOVEMENTS || !validId(input.id) || ledger.movements.some(m => m.id === input.id)) throw new Error("Movimentação duplicada ou limite atingido.");
  if (!validDate(input.date,min,max) || !validCents(input.cents)) throw new Error("Data ou valor inválido para o período demonstrativo.");
  if (!ledger.accounts.some(a => a.id === input.accountId)) throw new Error("Conta não encontrada.");
  if (!["income", "expense"].includes(input.kind) || !ledger.categories.some(c => c.id === input.categoryId && c.kind === input.kind)) throw new Error("Categoria incompatível com a movimentação.");
  if (input.reversalOf) {
    const original=ledger.movements.find(m=>m.id===input.reversalOf);
    if (!original || original.reversalOf || ledger.movements.some(m=>m.reversalOf===original.id) || input.date<original.date || input.accountId!==original.accountId || input.categoryId!==original.categoryId || input.kind!==original.kind || input.cents!==original.cents || input.billId!==original.billId) throw new Error("Estorno inconsistente ou repetido.");
  }
  return { ...ledger, movements: [...ledger.movements, { ...input, description: label(input.description, 120) }] };
}
export function cashReport(ledger: Ledger, start: string, end: string, min=DEMO_START, max=DEMO_END) {
  if (!validDate(start,min,max) || !validDate(end,min,max) || start > end || Date.parse(end)-Date.parse(start)>750*86400000) throw new Error("Selecione um período financeiro válido.");
  const accountBalances = ledger.accounts.map(a => ({ ...a, balance: a.openingCents }));
  const balances = new Map(accountBalances.map(a => [a.id, a]));
  let opening = accountBalances.reduce((sum, a) => sum + a.openingCents, 0);
  let income = 0, expense = 0;
  const dayMap = new Map<string, { income: number; expense: number }>();
  const categories = new Map<string, number>();
  for (const m of ledger.movements) {
    if (m.date > end) continue;
    const netCents = m.reversalOf ? -m.cents : m.cents;
    const signed = m.kind === "income" ? netCents : -netCents;
    const account = balances.get(m.accountId);
    if (!account) throw new Error("Movimentação sem conta.");
    account.balance += signed;
    if (m.date < start) { opening += signed; continue; }
    if (m.kind === "income") income += netCents; else expense += netCents;
    const day = dayMap.get(m.date) ?? { income: 0, expense: 0 };
    day[m.kind] += netCents;
    dayMap.set(m.date, day);
    categories.set(m.categoryId, (categories.get(m.categoryId) ?? 0) + netCents);
  }
  let balance = opening;
  const series = [];
  for (let time = Date.parse(start + "T00:00:00Z"); time <= Date.parse(end + "T00:00:00Z"); time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const day = dayMap.get(date) ?? { income: 0, expense: 0 };
    balance += day.income - day.expense;
    series.push({ date, ...day, balance });
  }
  const movements = ledger.movements.filter(m => m.date >= start && m.date <= end).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return { opening, income, expense, net: income - expense, balance, accounts: accountBalances, series, movements, categories: ledger.categories.map(c => ({ ...c, cents: categories.get(c.id) ?? 0 })).filter(c => c.cents !== 0) };
}
export function demoLedger(): Ledger {
  return {
    accounts: [{ id: "cash", name: "Caixa", kind: "cash", openingCents: 100_000 }, { id: "bank", name: "Banco demonstrativo", kind: "bank", openingCents: 500_000 }],
    categories: [{ id: "sales", name: "Vendas recebidas", kind: "income" }, { id: "other", name: "Outras receitas", kind: "income" }, { id: "supplies", name: "Insumos", kind: "expense" }, { id: "fees", name: "Taxas", kind: "expense" }],
    movements: [
      { id: "m1", date: "2026-12-01", accountId: "cash", categoryId: "sales", kind: "income", cents: 80_000, description: "Recebimento fictício" },
      { id: "m2", date: "2026-12-02", accountId: "bank", categoryId: "supplies", kind: "expense", cents: 25_000, description: "Compra fictícia de insumos" },
      { id: "m3", date: "2026-12-03", accountId: "bank", categoryId: "sales", kind: "income", cents: 120_000, description: "Recebimento fictício" },
      { id: "m4", date: "2026-12-04", accountId: "bank", categoryId: "fees", kind: "expense", cents: 5_000, description: "Taxas fictícias" },
    ],
  };
}
