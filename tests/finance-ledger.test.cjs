"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseCents, addAccount, addCategory, addMovement, cashReport, demoLedger } = require("../src/features/finance/ledger.ts");
const movement = (overrides = {}) => ({ id: "new", date: "2026-12-05", accountId: "bank", categoryId: "sales", kind: "income", cents: 12345, description: "Simulação", ...overrides });
test("centavos exatos e validação de valores", () => {
  assert.equal(parseCents("0,10") + parseCents("0.20"), 30);
  assert.equal(parseCents("1000,99"), 100099);
  assert.equal(parseCents("0", true), 0);
  for (const input of ["", "0", "-1", "1,234", "1e3", "Infinity", "1.000,00", "1000000,01"]) assert.throws(() => parseCents(input));
});
test("saldo inicial, entradas, saídas e saldos por conta reconciliam", () => {
  const report = cashReport(demoLedger(), "2026-12-01", "2026-12-05");
  assert.equal(report.opening, 600000);
  assert.equal(report.income, 200000);
  assert.equal(report.expense, 30000);
  assert.equal(report.net, 170000);
  assert.equal(report.balance, 770000);
  assert.equal(report.accounts.reduce((sum, a) => sum + a.balance, 0), report.balance);
  assert.equal(report.series.at(-1).balance, report.balance);
  assert.equal(report.series.length, 5);
});
test("período parcial carrega saldo anterior sem contar receitas duas vezes", () => {
  const report = cashReport(demoLedger(), "2026-12-03", "2026-12-03");
  assert.equal(report.opening, 655000);
  assert.equal(report.income, 120000);
  assert.equal(report.expense, 0);
  assert.equal(report.balance, 775000);
  assert.equal(report.movements.length, 1);
  assert.throws(() => cashReport(demoLedger(), "2026-12-10", "2026-12-01"));
  assert.throws(() => cashReport(demoLedger(), "2026-11-30", "2026-12-03"));
});
test("receitas e despesas novas são imutáveis e rejeitam duplicação ou categoria incorreta", () => {
  const original = demoLedger();
  const added = addMovement(original, movement());
  assert.equal(original.movements.length, 4);
  assert.equal(cashReport(added, "2026-12-01", "2026-12-05").balance, 782345);
  assert.throws(() => addMovement(added, movement()));
  for (const override of [{ accountId: "other" }, { categoryId: "fees" }, { cents: 0 }, { cents: 1.5 }, { date: "2026-12-32" }, { description: " " }]) assert.throws(() => addMovement(original, movement(override)));
  const spent = addMovement(added, movement({ id: "expense", categoryId: "fees", kind: "expense", cents: 1000 }));
  assert.equal(cashReport(spent, "2026-12-01", "2026-12-05").balance, 781345);
});
test("cadastros de contas e categorias impedem duplicidade e mantêm natureza", () => {
  let ledger = demoLedger();
  ledger = addAccount(ledger, { id: "new-account", name: "Plataforma", kind: "platform", openingCents: 1000 });
  ledger = addCategory(ledger, { id: "new-category", name: "Aluguel", kind: "expense" });
  assert.equal(cashReport(ledger, "2026-12-01", "2026-12-05").opening, 601000);
  assert.throws(() => addAccount(ledger, { id: "x", name: " caixa ", kind: "cash", openingCents: 0 }));
  assert.throws(() => addCategory(ledger, { id: "x", name: "ALUGUEL", kind: "expense" }));
  assert.throws(() => addMovement(ledger, movement({ categoryId: "new-category" })));
  assert.equal(demoLedger().accounts.length, 2);
});
test("saldo negativo permanece visível e não representa lucro", () => {
  const ledger = addMovement(demoLedger(), movement({ id: "big", accountId: "cash", categoryId: "supplies", kind: "expense", cents: 200000 }));
  const report = cashReport(ledger, "2026-12-05", "2026-12-05");
  assert.equal(report.accounts.find(a => a.id === "cash").balance, -20000);
  assert.equal(report.net, -200000);
});
