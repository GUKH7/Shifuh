"use strict";
const assert=require("node:assert/strict");
const test=require("node:test");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const Module=require("node:module");
const folder=path.resolve(__dirname,"../src/features/management-intelligence");
const cache=new Map();
function load(name){
 const file=path.resolve(folder,name+".ts");
 if(cache.has(file))return cache.get(file);
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
 const req=m.require.bind(m);m.require=id=>id.startsWith(".")?load(path.relative(folder,path.resolve(path.dirname(file),id))):req(id);
 m._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
 cache.set(file,m.exports);return m.exports;
}
const {analyzeProducts,productBounds}=load("product-intelligence");
const now=Date.parse("2026-12-05T12:00:00Z"), bounds=productBounds(now);
const catalog={restaurant:{},categories:[{id:"c",name:"Comidas",is_active:true}],products:["Arroz","Feijão","Suco","Salada"].map((name,i)=>({id:String(i),name,is_active:true,category_id:"c",price:10}))};
const item=(name,quantity=1)=>({product_name:name,quantity});
const order=(id,day,items,extra={})=>({id:String(id),created_at:new Date(Date.parse(bounds.end)-day*86400000+12*3600000).toISOString(),status:"done",is_test:false,order_items:items,...extra});
test("28 complete calendar days per period, Sao Paulo boundaries",()=>{
 assert.deepEqual(bounds,{start:"2026-10-10T03:00:00.000Z",split:"2026-11-07T03:00:00.000Z",end:"2026-12-05T03:00:00.000Z"});
 const a=analyzeProducts([order(1,1,[item("Arroz")]),order(2,29,[item("Arroz")]),order(3,0,[item("Arroz")]),order(4,57,[item("Arroz")]),order(5,1,[item("Arroz")],{is_test:true}),order(6,1,[item("Arroz")],{status:"canceled"})],catalog,now,true,true);
 assert.equal(a.orderCount,1);assert.equal(a.previousCount,1);
 assert.equal(a.days.reduce((s,p)=>s+p.current,0),1);
 assert.equal(a.hours[4].current,1);
 assert.equal(a.trends[0].current,1);
});
test("growth, decline, association with distinct products per order and support/lift",()=>{
 const rows=[...Array.from({length:40},(_,i)=>order("old"+i,29+i%28,[item("Arroz"),item("Feijão",2)])),...Array.from({length:40},(_,i)=>order("new"+i,1+i%28,i<10?[item("ARROZ",5),item("Suco"),item("Suco")]:[item("Salada")]))];
 const a=analyzeProducts(rows,catalog,now,true,true);
 assert.equal(a.trends.find(p=>p.name==="Arroz").current,50);
 assert.equal(a.trends.find(p=>p.name==="Feijão").change,-1);
 assert.equal(a.trends.find(p=>p.name==="Suco").change,null);
 assert.equal(a.combos[0].count,10);assert.equal(a.combos[0].support,0.25);assert.equal(a.combos[0].lift,4);
 assert.ok(a.actions.some(x=>x.id==="product-decline"));
 assert.ok(a.actions.some(x=>x.id==="product-growth"));
 assert.ok(a.actions.some(x=>x.id==="basket-combo"));
});
test("missing items, ambiguous/inactive names, incomplete reads and low sample fail safely",()=>{
 const rows=[order(1,1,[item("Arroz")]),order(2,29,[item("Arroz")])];
 assert.equal(analyzeProducts(rows,catalog,now,false,true),null);
 assert.equal(analyzeProducts([rows[0],rows[0]],catalog,now,true,true),null);
 assert.deepEqual(analyzeProducts(rows,catalog,now,true,false).trends,[]);
 assert.deepEqual(analyzeProducts([...rows,order(3,1,null)],catalog,now,true,true).trends,[]);
 const ambiguous={...catalog,products:[...catalog.products,{...catalog.products[0],id:"duplicate"}]};
 assert.deepEqual(analyzeProducts(rows,ambiguous,now,true,true).trends,[]);
 const inactive={...catalog,products:catalog.products.map(p=>({...p,is_active:false}))};
 assert.deepEqual(analyzeProducts(rows,inactive,now,true,true).trends,[]);
 assert.deepEqual(analyzeProducts(rows,catalog,now,true,true).actions,[]);
});
test("demand flags observed relative decline, not closed or zero-only slots",()=>{
 const rows=[...Array.from({length:40},(_,i)=>order("old"+i,29,[item("Arroz")])),...Array.from({length:10},(_,i)=>order("low"+i,1,[item("Arroz")])),...Array.from({length:30},(_,i)=>order("new"+i,2,[item("Arroz")],{created_at:new Date(Date.parse(bounds.end)-2*86400000+18*3600000).toISOString()}))];
 const a=analyzeProducts(rows,catalog,now,true,true);
 assert.ok(a.actions.some(x=>x.id==="demand-day"));
 assert.ok(a.actions.some(x=>x.id==="demand-hour"));
 assert.ok(!a.actions.some(x=>x.id==="basket-combo"));
});
test("scoped read uses exact count, date bounds, no customer fields or mutations",async()=>{
 const {loadProductAnalysis}=load("product-query");
 const rows=Array.from({length:1201},(_,i)=>order(String(i+1).padStart(6,"0"),1,[item("Arroz")]));
 const calls=[];
 const client={from(table){const call={table,filters:[],after:null,limit:0,count:false};return {
  select(columns,opts){call.columns=columns;call.count=opts.count==="exact";return this;},
  eq(k,v){call.filters.push([k,v]);return this;},gte(k,v){call.filters.push([k,v]);return this;},lt(k,v){call.filters.push([k,v]);return this;},
  order(k,o){assert.equal(k,"id");assert.equal(o.ascending,true);return this;},limit(v){call.limit=v;return this;},gt(k,v){assert.equal(k,"id");call.after=v;return this;},
  then(resolve){calls.push(call);return Promise.resolve({data:rows.filter(r=>call.after===null||r.id>call.after).slice(0,call.limit),count:call.count?rows.length:null,error:null}).then(resolve);}
 };}};
 const a=await loadProductAnalysis(client,"fake-tenant",catalog,now,true);
 assert.equal(a.orderCount,1201);assert.equal(calls.length,4);
 for(const c of calls){assert.equal(c.table,"orders");assert.deepEqual(c.filters.slice(0,3),[["restaurant_id","fake-tenant"],["status","done"],["is_test",false]]);assert.equal(c.limit,500);assert.ok(!c.columns.includes("customer_"));}
 const source=fs.readFileSync(path.join(folder,"product-query.ts"),"utf8");
 assert.doesNotMatch(source,/\.insert\(|\.update\(|\.delete\(|service_role/);
});
