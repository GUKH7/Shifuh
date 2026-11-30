"use strict";
// Integration test: real local Supabase/PostgREST, real application cron and actions,
// independent Node workers, HTTP provider fixture bound only to loopback.
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {execFileSync, spawn} = require("node:child_process");
const {createServer} = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const {createClient} = require("@supabase/supabase-js");
const ROOT=path.resolve(__dirname,"..");
const restaurantId="11111111-1111-4111-8111-111111111111";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function checked(result){if(result.error) throw Error(result.error.message);return result.data;}
function local(){
  assert.equal(process.env.IFOOD_PILOT_LOCAL_E2E,"1");
  const url=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname));
  assert.ok(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return createClient(url.href,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
}
function psql(sql){
  const status=execFileSync("supabase",["status","-o","env"],{encoding:"utf8"});
  const url=new URL(status.match(/^DB_URL="([^"]+)"$/m)[1]);
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname));
  assert.equal(url.protocol,"postgresql:");assert.equal(url.username,"postgres");assert.equal(url.pathname,"/postgres");assert.equal(url.search,"");
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith("PG")));
  env.PGPASSWORD=decodeURIComponent(url.password);env.PGCONNECT_TIMEOUT="5";
  return execFileSync("psql",["-X","-qAt","-w","-h",url.hostname,"-p",url.port,"-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1"],{input:sql,encoding:"utf8",env});
}
function load(relative,admin,userClient){
  const cache=new Map();
  const mocks={
    "@/lib/supabase/server":{createAdminClient:()=>admin,createClient:async()=>userClient},
    "@/lib/ifood/catalog":{getIfoodAccessToken:async()=>"fixture-only"},
    "next/server":{NextResponse:{json:(data,init)=>Response.json(data,init)}},
    "@sentry/nextjs":{captureMessage(){}},
  };
  const prev=Module._load;
  function compile(file){
    const filename=path.resolve(ROOT,file);
    if(cache.has(filename))return cache.get(filename).exports;
    const m=new Module(filename,module);m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename));cache.set(filename,m);
    const source=ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
    m._compile(source,filename);return m.exports;
  }
  Module._load=function(request,parent,isMain){
    if(Object.hasOwn(mocks,request))return mocks[request];
    if(request.startsWith("@/lib/ifood/"))return compile("src/"+request.slice(2)+".ts");
    return prev.call(this,request,parent,isMain);
  };
  try{return compile(relative);}finally{Module._load=prev;}
}
async function child(){
  const db=local();
  const provider=new URL(process.env.IFOOD_MERCHANT_API_BASE_URL);
  assert.equal(provider.hostname,"127.0.0.1");assert.equal(provider.protocol,"http:");
  assert.equal(process.env.IFOOD_ORDERS_ONLY,"true");
  const {GET}=load("src/app/api/cron/ifood/resilient-orders/route.ts",db);
  const res=await GET(new Request("http://localhost/api/cron/ifood/resilient-orders",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}}));
  const body=await res.json();console.log("PILOT_RESULT "+JSON.stringify({status:res.status,body}));
}
function worker(env){
  const p=spawn(process.execPath,[__filename,"--child"],{cwd:ROOT,env:{...process.env,...env},stdio:["ignore","pipe","pipe"]});
  let out="",err="";p.stdout.on("data",b=>out+=b);p.stderr.on("data",b=>err+=b);
  const timeout=setTimeout(()=>p.kill("SIGKILL"),30000);
  return new Promise((resolve,reject)=>{
    p.on("error",reject);p.on("close",code=>{
      clearTimeout(timeout);
      try{assert.equal(code,0,err+" "+out);const line=out.split("\n").find(s=>s.startsWith("PILOT_RESULT "));assert.ok(line,out);resolve(JSON.parse(line.slice(13)));}catch(e){reject(e);}
    });
  });
}
async function parent(){
  const db=local(),merchantId=randomUUID(),orderId=randomUUID(),scope={restaurantId,merchantId};
  assert.equal(checked(await db.from("ifood_integrations").select("id").eq("restaurant_id",restaurantId)).length,0,"Do not overwrite a fixture binding");
  psql(fs.readFileSync(path.join(ROOT,"docs/operations/ifood-pilot-persistence-local.sql"),"utf8")+"\nnotify pgrst, 'reload schema';\n");
  // PostgREST schema reload is asynchronous.
  const denied=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const login=await denied.auth.signInWithPassword({email:process.env.E2E_ADMIN_EMAIL,password:process.env.E2E_ADMIN_PASSWORD});assert.ifError(login.error);
  const calls=[],events=[];let holdPoll=false, held=null, providerCooldown=false, deliveredBy="MERCHANT";
  const push=code=>events.push({id:randomUUID(),orderId,merchantId,code,createdAt:new Date().toISOString()});
  const server=createServer(async(req,res)=>{
    try{
      assert.equal(req.headers.authorization,"Bearer fixture-only");
      const pathname=new URL(req.url,"http://127.0.0.1").pathname;
      if(pathname==="/events/v1.0/events:polling"){
        assert.equal(req.headers["x-polling-merchants"],merchantId);calls.push("poll");
        if(holdPoll){held=res;return;}
        if(providerCooldown){res.writeHead(429,{"Retry-After":"180","Content-Type":"application/json"});res.end("{}");return;}
        res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(events));return;
      }
      if(pathname==="/events/v1.0/events/acknowledgment"){
        let data="";for await(const chunk of req)data+=chunk;
        const ids=JSON.parse(data).map(x=>x.id);for(let i=events.length-1;i>=0;i--)if(ids.includes(events[i].id))events.splice(i,1);
        calls.push("ack");res.writeHead(204);res.end();return;
      }
      if(pathname==="/order/v1.0/orders/"+orderId){
        calls.push("detail");res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({id:orderId,merchant:{id:merchantId},displayId:"PILOT-TEST",isTest:true,orderType:"DELIVERY",customer:{name:"Cliente Simulado",phone:{number:"11999999999"}},delivery:{deliveredBy,deliveryAddress:{streetName:"Rua Teste",streetNumber:"1",city:"Suzano",state:"SP"}},items:[{name:"Produto de teste",quantity:1,unitPrice:25}],total:{subTotal:25,deliveryFee:0,orderAmount:25,benefits:0},payments:{methods:[{method:"CREDIT",type:"ONLINE"}]}}));return;
      }
      if(req.method==="POST"&&pathname.startsWith("/order/v1.0/orders/"+orderId+"/")){
        calls.push(pathname.split("/").pop());res.writeHead(204);res.end();return;
      }
      res.writeHead(404);res.end();
    }catch(error){res.writeHead(500);res.end(String(error));}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const env={IFOOD_MERCHANT_API_BASE_URL:"http://127.0.0.1:"+server.address().port,IFOOD_ORDERS_ONLY:"true",IFOOD_CUTOVER_PAUSED:"false",IFOOD_PILOT_RESTAURANT_ID:restaurantId,IFOOD_PILOT_MERCHANT_ID:merchantId,IFOOD_PILOT_RECEIVE_ENABLED:"true",IFOOD_PILOT_ACCEPT_ENABLED:"false",IFOOD_PILOT_DISPATCH_ENABLED:"true",IFOOD_PERSISTED_REPLAY_ENABLED:"false",CRON_SECRET:"fixture-cron"};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
  const tick=async()=>{const x=await worker(env);assert.equal(x.status,200,JSON.stringify(x));return x;};
  let localId;
  try{
    checked(await db.from("ifood_integrations").insert({restaurant_id:restaurantId,merchant_id:merchantId,status:"connected",order_sync_enabled:true}));
    // Wait until service-role-only RPC is exposed, no remote DB involved.
    let exposed=false;for(let i=0;i<40;i++){const x=await db.rpc("ifood_pilot_work",{p_restaurant:restaurantId,p_merchant:merchantId});if(!x.error){exposed=true;break;}await sleep(250);}
    assert.ok(exposed,"pilot RPC schema reload");
    const persistence=load("src/lib/ifood/pilot-persistence.ts",db);
    const unauthorized=await denied.rpc("ifood_pilot_claim_poll",{p_restaurant:restaurantId,p_merchant:merchantId,p_token:randomUUID()});assert.ok(unauthorized.error);
    const forged=await denied.from("ifood_order_events").insert({restaurant_id:restaurantId,merchant_id:merchantId,ifood_order_id:orderId,ifood_event_id:randomUUID(),event_code:"RTP",processed_at:new Date().toISOString()});assert.ok(forged.error);
    // Real separate workers: one holds a poll while another attempts to claim.
    holdPoll=true;push("PLC");const first=tick();
    for(let i=0;i<200&&!held;i++)await sleep(25);
    assert.ok(held,"first worker reached mock HTTP");
    const second=await tick();assert.equal(second.body.results[0].skipped,"busy_or_cooldown");assert.equal(calls.filter(x=>x==="poll").length,1);
    holdPoll=false;held.writeHead(200,{"Content-Type":"application/json"});held.end(JSON.stringify(events));held=null;await first;
    const readOrder=async()=>checked(await db.from("orders").select("id,status").eq("restaurant_id",restaurantId).eq("external_order_id",orderId).single());
    let order=await readOrder();localId=order.id;assert.equal(order.status,"pending");
    const {POST}=load("src/app/api/integrations/ifood/orders/action/route.ts",db,denied);
    const action=async name=>POST(new Request("http://localhost/action",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({orderId:localId,action:name})}));
    assert.equal((await action("confirm")).status,403);assert.equal((await action("dispatch")).status,409);
    push("CFM");await tick();assert.equal((await readOrder()).status,"preparing");
    const clicks=await Promise.all([action("dispatch"),action("dispatch")]);assert.deepEqual(clicks.map(x=>x.status),[202,202]);
    assert.equal(checked(await db.from("ifood_pilot_commands").select("operation").eq("merchant_id",merchantId)).length,2);
    await tick();assert.equal(calls.filter(x=>x==="readyToPickup").length,1);assert.equal(calls.filter(x=>x==="dispatch").length,0);assert.equal((await readOrder()).status,"preparing");
    await tick();assert.equal(calls.filter(x=>x==="readyToPickup").length,1);
    push("RTP");await tick();assert.equal(calls.filter(x=>x==="dispatch").length,1);assert.equal((await readOrder()).status,"preparing");
    await tick();assert.equal(calls.filter(x=>x==="dispatch").length,1);
    push("DSP");await tick();assert.equal((await readOrder()).status,"delivering");assert.equal((await action("dispatch")).status,200);
    assert.deepEqual(checked(await db.from("ifood_pilot_commands").select("state").eq("merchant_id",merchantId)).map(x=>x.state),["observed","observed"]);
    assert.equal(calls.filter(x=>x==="confirm").length,0);
    // Real SQL cooldown across process restart. Do not wait 180s; inspect DB.
    providerCooldown=true;const limited=await worker(env);assert.equal(limited.status,500);assert.equal(limited.body.results[0].retryAfterSeconds,180);
    const polls=calls.filter(x=>x==="poll").length;providerCooldown=false;
    const skipped=await tick();assert.equal(skipped.body.results[0].skipped,"busy_or_cooldown");assert.equal(calls.filter(x=>x==="poll").length,polls);
    const guard=checked(await db.from("ifood_pilot_poll_guard").select("retry_not_before,lease_until").eq("merchant_id",merchantId).single());
    assert.ok(Date.parse(guard.retry_not_before)>Date.now()+150000);
    assert.equal(await persistence.claimPilotPolling(db,scope,randomUUID()),false);
    console.log("PILOT_LOCAL_OK: real local SQL, separate worker poll race, owner RPC denial, PLC/CFM/RTP/DSP, duplicate click, persisted Retry-After");
  }finally{
    if(held){held.destroy();held=null;}
    server.closeAllConnections();await new Promise(r=>server.close(r));
    for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
    // All changes below are limited to the disposable test stack.
    checked(await db.from("ifood_order_events").delete().eq("merchant_id",merchantId));
    if(localId){checked(await db.from("order_items").delete().eq("order_id",localId));checked(await db.from("orders").delete().eq("id",localId));}
    checked(await db.from("ifood_integrations").delete().eq("restaurant_id",restaurantId).eq("merchant_id",merchantId));
    psql("drop function public.ifood_pilot_finish_command(uuid,text,uuid,text,text,uuid,boolean); drop function public.ifood_pilot_claim_command(uuid,text,uuid,text,text,uuid); drop function public.ifood_pilot_work(uuid,text); drop function public.ifood_pilot_request_command(uuid,text,uuid,text,boolean); drop function public.ifood_pilot_stage(uuid,text,uuid,text); drop function public.ifood_pilot_finish_poll(uuid,text,uuid,bigint,boolean); drop function public.ifood_pilot_claim_poll(uuid,text,uuid); drop table public.ifood_pilot_commands,public.ifood_pilot_poll_guard; grant insert,update,delete on public.ifood_order_events to authenticated; notify pgrst, 'reload schema';");
  }
}
(process.argv.includes("--child")?child():parent()).catch(error=>{console.error(error);process.exitCode=1;});
