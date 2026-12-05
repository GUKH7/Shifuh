"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const Module = require("node:module");
function load(name) {
  const file = path.resolve(__dirname, "../src/features/management-intelligence", name + ".ts");
  const mod = new Module(file, module);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  const original = mod.require.bind(mod);
  mod.require = id => id === "./metrics" ? metrics : original(id);
  mod._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
  return mod.exports;
}
const metrics = load("metrics");
const {getSalesInsights} = load("insights");
const {readReportRows} = load("report-pagination");
const {summarizeSales, resolveSalesChannel, salesByChannel} = metrics;
test("only completed non-test orders count as sales; cents and cancellation denominator", () => {
  const result = summarizeSales([{status:"done",total:0.1},{status:"done",total:0.2},{status:"pending",total:40},{status:"canceled",total:80},{status:"done",total:100,is_test:true}]);
  assert.equal(result.revenue,0.3); assert.equal(result.ticket,0.15); assert.equal(result.openValue,40); assert.equal(result.count,4); assert.equal(result.cancellationRate,1/3);
});
test("pickup is not a source and explicit channels remain distinct", () => {
  assert.equal(resolveSalesChannel({status:"done",total:10,external_source:"storefront",address:{fulfillment_type:"pickup"}}),"storefront");
  assert.equal(resolveSalesChannel({status:"done",total:10,address:{fulfillment_type:"pickup"}}),"other");
  assert.equal(resolveSalesChannel({status:"done",total:10,external_source:"counter"}),"counter");
  assert.equal(salesByChannel([{status:"done",total:10,external_source:"ifood"},{status:"pending",total:20,external_source:"ifood"}])[0].revenue,10);
});
test("recommendations require complete data and minimum samples", () => {
  const now=Date.parse("2026-12-01T12:00:00Z");
  const row=(status,total,days)=>({status,total,created_at:new Date(now-days*86400000).toISOString()});
  const orders=[...Array.from({length:20},()=>row("done",30,40)),...Array.from({length:20},()=>row("done",15,2)),...Array.from({length:5},()=>row("canceled",20,2))];
  assert.deepEqual(getSalesInsights(orders,now,false),[]);
  assert.deepEqual(getSalesInsights([row("canceled",50,1)],now,true),[]);
  assert.deepEqual(getSalesInsights(orders,now,true).map(x=>x.id),["cancel-rate","sales-decline","ticket-decline"]);
});
test("new branch disables Vercel deploy", () => {
  assert.equal(JSON.parse(fs.readFileSync("vercel.json","utf8")).git.deploymentEnabled["feat/management-intelligence-v1-20261205"],false);
});

test("commercial query is tenant-scoped, bounded, paginated and read-only", () => {
  const source=fs.readFileSync("src/features/commercial-actions/CommercialActionsWorkspace.tsx","utf8");
  assert.match(source,/maxRows = 15000/);
  assert.match(source,/\.range\(offset, offset \+ pageSize - 1\)/);
  assert.match(source,/\.eq\("restaurant_id", restaurant\.id\)\.eq\("is_test", false\)/);
  assert.match(source,/getSalesInsights\(sales, now, complete\)/);
  assert.doesNotMatch(source,/\.insert\(|\.upsert\(|\.update\(|\.delete\(/);
});

const fakeOrders = n => Array.from({length:n},(_,i)=>({id:String(i+1).padStart(8,"0"),created_at:new Date(Date.UTC(2026,0,1,0,i)).toISOString(),status:"done",total:25}));
const fakeReader = (rows, cap=500) => async ({after,limit,count}) => ({data:rows.filter(row=>after===null||row.id>after).slice(0,Math.min(limit,cap)),count:count?rows.length:null,error:null});
test("reports read 2503 orders even with short server pages", async () => {
  const rows=fakeOrders(2503);
  const loaded=await readReportRows(fakeReader(rows,173));
  assert.equal(loaded.length,2503);
  assert.equal(new Set(loaded.map(row=>row.id)).size,2503);
  assert.equal(loaded[0].id,rows.at(-1).id);
  assert.equal(summarizeSales(loaded).revenue,62575);
});
test("empty and exact page boundary", async () => {
  assert.deepEqual(await readReportRows(fakeReader([])),[]);
  assert.equal((await readReportRows(fakeReader(fakeOrders(1000)))).length,1000);
});
test("reports reject truncation, duplicates, missing count, oversize and failed pages", async () => {
  const rows=fakeOrders(1200);
  await assert.rejects(readReportRows(async request=>({...await fakeReader(rows.slice(0,500))(request),count:request.count?1200:null})),/mudaram/);
  await assert.rejects(readReportRows(async request=>({data:rows.slice(0,500),error:null,count:request.count?rows.length:null})),/repetidos/);
  await assert.rejects(readReportRows(async()=>({data:[],error:null,count:null})),/quantidade/);
  await assert.rejects(readReportRows(fakeReader(rows),{maxRows:1000}),/intervalo menor/);
  await assert.rejects(readReportRows(async request=>request.after?{data:null,error:"network"}:fakeReader(rows)(request)),/todos os pedidos/);
  await assert.rejects(readReportRows(fakeReader(rows),{isCanceled:()=>true}),/cancelada/);
});
test("reports are tenant-scoped and use keyset pages", () => {
  for (const file of ["src/app/admin/(painel)/DashboardPeriodWorkspace.tsx","src/app/admin/(painel)/history/HistoryWorkspace.tsx"]) {
    const source=fs.readFileSync(file,"utf8");
    assert.match(source,/readReportRows</);
    assert.match(source,/\.gt\("id", after\)/);
    assert.match(source,/\.eq\("is_test", false\)/);
    assert.match(source,/count: "exact"/);
    assert.doesNotMatch(source,/orders\.length >= 1000/);
  }
});
