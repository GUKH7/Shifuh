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
