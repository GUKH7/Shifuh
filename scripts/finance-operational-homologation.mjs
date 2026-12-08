import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const api=process.env.NEXT_PUBLIC_SUPABASE_URL;
if(process.env.FINANCE_LOCAL_E2E!=="1"||!["http://127.0.0.1:54321","http://localhost:54321"].includes(api))throw Error("Operational finance local only");
function sql(args){const p=spawnSync("psql",["-X","-v","ON_ERROR_STOP=1","postgresql://postgres:postgres@127.0.0.1:54322/postgres",...args],{stdio:"inherit"});if(p.error||p.status!==0)throw Error("Local SQL failed");}
// Supabase installs the schema through migrations when the local stack is reset.
const mode=process.argv[2];
if(mode!=="--validate-installed"){
  if(mode!==undefined&&mode!=="--check-installed")throw Error("Unknown local finance validation mode");
  sql(["-c",`do $$
  begin
    if to_regclass('finance_operational_private.activation') is null
      or to_regprocedure('public.finance_operational_context(uuid)') is null
      or to_regprocedure('public.finance_operational_save(uuid,integer,jsonb)') is null then
      raise exception 'Operational finance migration is missing from the local database';
    end if;
  end;
  $$;`]);
  if(mode==="--check-installed"){
    console.log("FINANCE_OPERATIONAL_SCHEMA_OK");
    process.exit(0);
  }
}
// --validate-installed is used after the schema check on the same disposable
// stack. The complete authenticated journey below must still run and pass.
const require=createRequire(import.meta.url);
const {realMonths}=require("../src/features/finance/operational-period.ts");
const {monthlyBills,addRule,saveBill}=require("../src/features/finance/planning.ts");
const {linkedOrder,partialSettlement,monthlyClosing}=require("../src/features/finance/cycle2.ts");
const {addMovement}=require("../src/features/finance/ledger.ts");
const {normalizeBills}=require("../src/features/finance/normalized-payload.ts");
const own="11111111-1111-4111-8111-111111111111",foreign="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const client=createClient(api,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
assert.equal((await client.auth.signInWithPassword({email:process.env.E2E_ADMIN_EMAIL,password:process.env.E2E_ADMIN_PASSWORD})).error,null);
const context=(id=own)=>client.rpc("finance_operational_context",{p_restaurant:id});
const save=(expected,payload,id=own)=>client.rpc("finance_operational_save",{p_restaurant:id,p_expected:expected,p_payload:payload});
assert.ok((await context()).error,"Default must be disabled");
assert.ok((await save(0,{})).error);
sql(["-c","insert into finance_operational_private.activation(restaurant_id,enabled,start_month) values ('"+own+"',true,(date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '1 month')::date),('"+foreign+"',true,(date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '1 month')::date);"]);
assert.ok((await context(foreign)).error);
assert.ok((await client.schema("finance_operational_private").from("activation").select("*")).error);
let loaded=await context();assert.equal(loaded.error,null,JSON.stringify(loaded.error));
const baseline=loaded.data,months=realMonths(baseline.startMonth,baseline.today),month=baseline.today.slice(0,7),prior=months[0];
assert.equal(baseline.saved,null);
const priorId="f1000000-0000-4000-8000-000000000001",currentId="f1000000-0000-4000-8000-000000000002",foreignId="f1000000-0000-4000-8000-000000000003";
const fixtures=[
 [priorId,own,"done",false,123.45,"((date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '30 minutes') at time zone 'America/Sao_Paulo')"],
 [currentId,own,"done",false,200,"now()"],
 [foreignId,foreign,"done",false,999,"now()"],
 ["f1000000-0000-4000-8000-000000000004",own,"pending",false,999,"now()"],
 ["f1000000-0000-4000-8000-000000000005",own,"canceled",false,999,"now()"],
 ["f1000000-0000-4000-8000-000000000006",own,"done",true,999,"now()"]
];
sql(["-c","insert into public.orders(id,restaurant_id,customer_name,customer_phone,subtotal,delivery_fee,discount,total,status,payment_method,created_at,is_test) values "+fixtures.map(([id,restaurant,status,isTest,total,date])=>"('"+id+"','"+restaurant+"','Finance fixture','11900000000',"+total+",0,0,"+total+",'"+status+"','pix',"+date+","+isTest+")").join(",")+";"]);
loaded=await context();assert.equal(loaded.error,null,JSON.stringify(loaded.error));
const config=loaded.data;
assert.equal(config.today,baseline.today,"Fixture crossed the São Paulo midnight; retry on fresh local stack");
assert.equal(config.sales[prior].cents,baseline.sales[prior].cents+12345);
assert.equal(config.sales[prior].count,baseline.sales[prior].count+1);
assert.equal(config.sales[month].cents,baseline.sales[month].cents+20000);
assert.equal(config.sales[month].count,baseline.sales[month].count+1);
const row=config.sales[month].orders.find(o=>o.id===currentId);
assert.ok(row);assert.equal(row.gross,20000);assert.ok(!config.sales[month].orders.some(o=>o.id===foreignId));
let ledger={accounts:[{id:"cash",name:"Caixa",kind:"cash",openingCents:0}],categories:[{id:"sales",name:"Vendas",kind:"income"},{id:"fees",name:"Taxas",kind:"expense"},{id:"supplies",name:"Insumos",kind:"expense"}],movements:[]},plan={rules:[],bills:[]},orders=[],closings=[],assumptions={};
const payload=()=>({version:1,ledger,plan:{...plan,bills:normalizeBills(months.flatMap(m=>monthlyBills(plan,m,months)))},orders,closings,assumptions});
const ok=async(expected)=>{const r=await save(expected,payload());assert.equal(r.error,null,JSON.stringify(r.error));assert.equal(r.data,expected+1);};
await ok(0);
const order=linkedOrder(orders,{id:row.id,month,gross:row.gross,fees:100,dueDay:15},months);
orders=[order];
plan=addRule(plan,{id:"order-"+order.id,description:"Repasse teste local",kind:"income",nature:"occasional",categoryId:"sales",estimate:order.net,firstMonth:month,dueDay:15,recurring:false},months);
plan=saveBill(plan,{...monthlyBills(plan,month,months).find(b=>b.ruleId==="order-"+order.id),locked:true});
plan=addRule(plan,{id:"fee-"+order.id,description:"Taxa teste local",kind:"expense",nature:"variable",categoryId:"fees",estimate:100,firstMonth:month,dueDay:15,recurring:false},months);
plan=saveBill(plan,{...monthlyBills(plan,month,months).find(b=>b.ruleId==="fee-"+order.id),actual:100,paid:100,settled:true,locked:true});
const forged=structuredClone(payload());forged.orders[0].id=foreignId;
assert.ok((await save(1,forged)).error);
const forgedAmount=structuredClone(payload());forgedAmount.orders[0].gross+=100;forgedAmount.orders[0].net+=100;
assert.ok((await save(1,forgedAmount)).error);
await ok(1);
const bill=monthlyBills(plan,month,months).find(b=>b.ruleId==="order-"+order.id);
const partial=partialSettlement(bill,100,"operational-payment","cash",config.today);
ledger=addMovement(ledger,partial.movement,months[0]+"-01",config.today);plan=saveBill(plan,partial.bill);
await ok(2);
const a={budgetRevenue:0,salesToDate:config.sales[prior].cents,elapsedDays:26,operatingDays:26,targetMargin:20,ticketCents:0};
assumptions[prior]={...a,salesToDate:a.salesToDate-1};closings=[monthlyClosing(prior,monthlyBills(plan,prior,months),orders,assumptions[prior],true)];
assert.ok((await save(3,payload())).error,"Stale source revenue accepted");
assumptions[prior]=a;closings=[monthlyClosing(prior,monthlyBills(plan,prior,months),orders,a,true)];
await ok(3);
const wrong=structuredClone(payload());wrong.closings[0].result=1;assert.ok((await save(4,wrong)).error);
const future=structuredClone(payload());future.assumptions[month]={...a,salesToDate:config.sales[month].cents};future.closings.push(monthlyClosing(month,monthlyBills(plan,month,months),orders,future.assumptions[month],true));assert.ok((await save(4,future)).error);
loaded=await context();assert.equal(loaded.error,null);assert.equal(loaded.data.saved.revision,4);assert.equal(loaded.data.saved.payload.ledger.movements.length,1);assert.equal(loaded.data.saved.payload.closings[0].revenue,a.salesToDate);
sql(["-c","update public.orders set total=total+1,subtotal=subtotal+1 where id=\'"+priorId+"\';"]);
loaded=await context();assert.equal(loaded.data.saved.payload.closings[0].revenue,a.salesToDate);assert.equal(loaded.data.sales[prior].cents,a.salesToDate+100);
assert.ok((await save(3,payload())).error);
await client.auth.signOut();assert.ok((await context()).error);
sql(["-c","update finance_operational_private.activation set enabled=false where restaurant_id='"+own+"';"]);
assert.equal((await client.auth.signInWithPassword({email:process.env.E2E_ADMIN_EMAIL,password:process.env.E2E_ADMIN_PASSWORD})).error,null);
assert.ok((await context()).error);assert.ok((await save(4,payload())).error);
sql(["-c","update finance_operational_private.activation set enabled=true where restaurant_id='"+own+"';"]);
assert.equal((await context()).data.saved.revision,4);
console.log("FINANCE_OPERATIONAL_ACTIVATION_OK");
console.log("FINANCE_OPERATIONAL_ORDERS_OK");
console.log("FINANCE_OPERATIONAL_TRANSACTION_OK");
