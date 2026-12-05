"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const Module = require("node:module");
const folder = path.resolve(__dirname,"../src/features/management-intelligence");
const cache = new Map();
function load(file) {
  const p = path.resolve(folder,file+".ts");
  if (cache.has(p)) return cache.get(p);
  const m = new Module(p,module); m.filename=p; m.paths=Module._nodeModulePaths(path.dirname(p));
  const req=m.require.bind(m);
  m.require=id=>id.startsWith(".")?load(path.relative(folder,path.resolve(path.dirname(p),id))):req(id);
  m._compile(ts.transpileModule(fs.readFileSync(p,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,p);
  cache.set(p,m.exports);return m.exports;
}
const {buildRfmProfiles,summarizeRfm,getRfmActions,rfmBounds}=load("rfm");
const now=Date.parse("2026-12-01T12:00:00Z"),day=86400000;
const order=(id,phone,age,total=40,extra={})=>({id,customer_phone:phone,created_at:new Date(now-age*day).toISOString(),status:"done",is_test:false,total,...extra});
const phone=n=>"1198000000"+n;
test("RFM normalizes phones, sums cents, ignores invalid, open, test, canceled and out-of-window purchases",()=>{
 const rows=[...Array.from({length:5},(_,i)=>order("vip"+i,i%2?"+55 "+phone(1):phone(1),i+1,40)),
 order("open",phone(1),0,999,{status:"pending"}),order("cancel",phone(1),0,999,{status:"canceled"}),order("test",phone(1),0,999,{is_test:true}),order("old",phone(1),181,999),order("future",phone(1),-1,999),order("bad",null,1),order("dummy","00000000000",1)];
 const p=buildRfmProfiles(rows,now,true);
 assert.equal(p.length,1);assert.deepEqual(p[0],{key:phone(1),recency:1,frequency:5,monetary:200,r:5,f:4,m:4,segment:"vip"});
 assert.deepEqual(buildRfmProfiles(rows,now,false),[]);
 assert.deepEqual(buildRfmProfiles([rows[0],rows[0]],now,true),[]);
});
test("boundary segments and minimum action sample",()=>{
 const rows=[order("a",phone(1),29),order("b",phone(2),30),order("c",phone(3),89),order("d",phone(4),90),order("e",phone(5),180),order("f",phone(6),181)];
 const p=buildRfmProfiles(rows,now,true);
 assert.deepEqual(summarizeRfm(p),{vip:0,loyal:0,developing:0,single:1,"at-risk":2,dormant:2});
 assert.deepEqual(getRfmActions(p,false),[]);
 assert.deepEqual(getRfmActions(p.slice(0,4),true),[]);
 assert.deepEqual(getRfmActions(p,true).map(x=>x.id),["rfm-risk","rfm-dormant"]);
 assert.equal(Date.parse(rfmBounds(now).start),now-180*day);
});
test("recurring, developing, and VIP thresholds are distinct",()=>{
 const rows=[...Array.from({length:3},(_,i)=>order("a"+i,phone(1),1+i,10)),...Array.from({length:2},(_,i)=>order("b"+i,phone(2),i,10)),...Array.from({length:5},(_,i)=>order("c"+i,phone(3),i,39.99))];
 const p=buildRfmProfiles(rows,now,true);
 assert.deepEqual(p.map(x=>x.segment),["loyal","developing","loyal"]);
 assert.equal(p[2].monetary,199.95);
});
test("both screens reuse bounded restaurant-scoped read-only RFM query",()=>{
 const query=fs.readFileSync(path.join(folder,"rfm-query.ts"),"utf8");
 assert.match(query,/readReportRows<RfmOrder>/);
 assert.match(query,/\.eq\("restaurant_id", restaurantId\)\.eq\("status","done"\)\.eq\("is_test",false\)/);
 assert.doesNotMatch(query,/\.insert\(|\.update\(|\.delete\(|service_role/);
 const clients=fs.readFileSync("src/app/admin/(painel)/clients/ClientsWorkspace.tsx","utf8");
 const actions=fs.readFileSync("src/features/commercial-actions/CommercialActionsWorkspace.tsx","utf8");
 assert.match(clients,/loadRfmProfiles\(supabase, restaurantId/);
 assert.match(clients,/rfmFilter !== "all" && \(!rfmReady \|\| rfmByKey/);
 assert.match(actions,/getRfmActions\(rfm \?\? \[\], rfm !== null\)/);
});

test("VIP and repeat-purchase recommendations use aggregate counts and targeted links",()=>{
 const rows=[...Array.from({length:5},(_,i)=>order("v"+i,phone(1),i,40)),
  order("s2",phone(2),1),order("s3",phone(3),2),order("s4",phone(4),3),order("s5",phone(5),4)];
 const actions=getRfmActions(buildRfmProfiles(rows,now,true),true);
 assert.deepEqual(actions.map(a=>a.href),["/admin/clients?rfm=vip","/admin/clients?rfm=single"]);
 assert.ok(actions.every(a=>!JSON.stringify(a).includes(phone(1))));
});
test("RFM query reads exact count with keyset pagination and never broadens tenant scope",async()=>{
 const {loadRfmProfiles}=load("rfm-query");
 const data=Array.from({length:1201},(_,i)=>order(String(i+1).padStart(6,"0"),phone(1),i%20,10));
 const requests=[];
 const client={from(table){
   const call={table,filters:[],after:null,limit:0,count:false};
   const query={select(columns,opts){call.columns=columns;call.count=opts.count==="exact";return this;},
    eq(key,value){call.filters.push([key,value]);return this;},
    gte(key,value){call.filters.push(["gte:"+key,value]);return this;},
    lte(key,value){call.filters.push(["lte:"+key,value]);return this;},
    order(key,opts){assert.equal(key,"id");assert.equal(opts.ascending,true);return this;},
    limit(value){call.limit=value;return this;},gt(key,value){assert.equal(key,"id");call.after=value;return this;},
    then(resolve){requests.push(call);return Promise.resolve({data:data.filter(row=>call.after===null||row.id>call.after).slice(0,call.limit),count:call.count?data.length:null,error:null}).then(resolve);}};
   return query;
 }};
 const profiles=await loadRfmProfiles(client,"fake-restaurant",now);
 assert.equal(profiles[0].frequency,1201);assert.equal(profiles[0].monetary,12010);
 assert.equal(requests.length,4);
 for(const request of requests){
   assert.equal(request.table,"orders");
   assert.deepEqual(request.filters.slice(0,3),[["restaurant_id","fake-restaurant"],["status","done"],["is_test",false]]);
   assert.equal(request.limit,500);
   assert.ok(!request.columns.includes("customer_name"));
 }
});
