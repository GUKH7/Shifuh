"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {demoPlan,addRule,monthlyBills,confirmBill,settleBill,projectMonth,dueDate}=require("../src/features/finance/planning.ts");
const assumptions={budgetRevenue:6000000,salesToDate:4000000,elapsedDays:20,operatingDays:30,targetMargin:20,ticketCents:3500};
test("recorrência determinística, meses curtos e eventual não replica",()=>{
 const p=demoPlan();assert.equal(monthlyBills(p,"2026-12").length,6);assert.equal(monthlyBills(p,"2027-02").length,4);
 assert.equal(dueDate("2027-02",31),"2027-02-28");assert.deepEqual(monthlyBills(p,"2027-01"),monthlyBills(p,"2027-01"));
 assert.throws(()=>addRule(p,p.rules[0]));assert.throws(()=>dueDate("2027-03",1));
});
test("variáveis confirmadas substituem previsão sem mudar orçamento nem outros meses",()=>{
 const p=demoPlan();const next=confirmBill(p,"2026-12","market-2026-12",1800000);
 const r=projectMonth(monthlyBills(next,"2026-12"),assumptions);
 assert.equal(r.budgetExpense,3350000);assert.equal(r.forecastExpense,3550000);assert.equal(r.confirmedExpense,3400000);assert.equal(r.unconfirmed,1);
 assert.equal(monthlyBills(next,"2027-01").find(b=>b.ruleId==="market").actual,null);
 assert.equal(monthlyBills(p,"2026-12").find(b=>b.ruleId==="market").actual,null);
});
test("liquidação gera movimento único, sem alterar competência ou orçamento",()=>{
 const p=demoPlan();assert.throws(()=>settleBill(p,"2026-12","market-2026-12","cash","2026-12-05"));
 const s=settleBill(p,"2026-12","rent-2026-12","bank","2027-01-03");
 assert.equal(s.movement.cents,300000);assert.equal(s.movement.kind,"expense");assert.equal(s.movement.id,"bill-rent-2026-12");
 assert.throws(()=>settleBill(s.plan,"2026-12","rent-2026-12","bank","2027-01-03"));
 assert.throws(()=>confirmBill(s.plan,"2026-12","rent-2026-12",1));
 const before=projectMonth(monthlyBills(p,"2026-12"),assumptions),after=projectMonth(monthlyBills(s.plan,"2026-12"),assumptions);
 assert.equal(after.payable,before.payable-300000);assert.equal(after.forecastExpense,before.forecastExpense);
});
test("projeção, margem, equilíbrio e recebíveis não duplicam faturamento",()=>{
 const r=projectMonth(monthlyBills(demoPlan(),"2026-12"),assumptions);
 assert.equal(r.forecastRevenue,6000000);assert.equal(r.result,2650000);assert.equal(r.receivable,400000);assert.equal(r.budgetResult,2650000);
 assert.ok(Math.abs(r.margin-44.166666666666664)<1e-8);assert.equal(r.breakEven,2258824);assert.equal(r.target,3147541);assert.equal(r.daily,0);
});
test("sem dias, faturamento zero, meta impossível e fim do mês sem divisão por zero",()=>{
 const bills=monthlyBills(demoPlan(),"2026-12");
 const empty=projectMonth(bills,{...assumptions,elapsedDays:0,salesToDate:0});assert.equal(empty.forecastRevenue,null);assert.equal(empty.margin,null);
 const zero=projectMonth(bills,{...assumptions,salesToDate:0});assert.equal(zero.margin,null);assert.equal(zero.breakEven,null);
 const impossible=projectMonth(bills,{...assumptions,targetMargin:99});assert.equal(impossible.target,null);
 const final=projectMonth(bills,{...assumptions,elapsedDays:30});assert.equal(final.daily,null);assert.throws(()=>projectMonth(bills,{...assumptions,elapsedDays:31}));
});
