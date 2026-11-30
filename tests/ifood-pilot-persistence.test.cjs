const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const Module=require("node:module");
const ts=require("typescript");
const file=path.resolve(__dirname,"../src/lib/ifood/pilot-persistence.ts");
const mod=new Module(file,module);
mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {claimPilotPolling,finishPilotPolling,requestPilotCommand,advancePilotCommands,retryDelay}=mod.exports;
const scope={restaurantId:"villa-fixture",merchantId:"merchant-fixture"};
function fake(){
  let token=null, until=0, leaseUntil=0, now=0, stage="confirmed";
  const commands=new Map(), calls=[];
  return {commands,calls,setStage(s){stage=s;},setNow(n){now=n;},rpc:async(name,a)=>{
    const result=data=>({data,error:null});
    if(name==="ifood_pilot_claim_poll"){
      if(now<leaseUntil || now<until)return result(false); token=a.p_token;leaseUntil=now+120000; return result(true);
    }
    if(name==="ifood_pilot_finish_poll"){
      if(token!==a.p_token||now>=leaseUntil)return result(false);token=null;if(!a.p_keep_lease)leaseUntil=0;until=Math.max(until,now+a.p_retry_ms);return result(true);
    }
    if(name==="ifood_pilot_request_command"){
      if(!["confirmed","ready","dispatched"].includes(stage))return result("blocked");
      if(stage==="dispatched")return result("observed");
      if(!commands.has("ready"))commands.set("ready",{state:stage==="ready"?"observed":"requested"});
      if(a.p_dispatch&&!commands.has("dispatch"))commands.set("dispatch",{state:"requested"});
      return result("pending");
    }
    if(name==="ifood_pilot_work"){
      if(["ready","dispatched"].includes(stage)&&commands.has("ready"))commands.get("ready").state="observed";
      if(stage==="dispatched"&&commands.has("dispatch"))commands.get("dispatch").state="observed";
      return result([...commands].filter(([op,c])=>c.state==="requested"&&((op==="ready"&&stage==="confirmed")||(op==="dispatch"&&stage==="ready"))).map(([operation])=>({operation,local_order_id:"local",ifood_order_id:"external"})));
    }
    if(name==="ifood_pilot_claim_command"){
      const c=commands.get(a.p_operation);
      if(!c||c.state!=="requested"||!((a.p_operation==="ready"&&stage==="confirmed")||(a.p_operation==="dispatch"&&stage==="ready")))return result(false);
      c.state="reserved";c.token=a.p_token;return result(true);
    }
    if(name==="ifood_pilot_finish_command"){
      const c=commands.get(a.p_operation);
      if(!c||c.state!=="reserved"||c.token!==a.p_token)return result(false);
      c.state=a.p_submitted?"submitted":"uncertain";return result(true);
    }
    throw Error(name);
  }};
}
let seq=0;
const token=()=>String(++seq);
const advance=(db,overrides={})=>advancePilotCommands(db,scope,{ready:async()=>db.calls.push("ready"),dispatch:async()=>db.calls.push("dispatch"),...overrides},new AbortController().signal,()=>true,token);
test("independent workers compete for durable polling and honor cooldown",async()=>{
  const db=fake();
  assert.deepEqual(await Promise.all([claimPilotPolling(db,scope,"a"),claimPilotPolling(db,scope,"b")]),[true,false]);
  await assert.rejects(finishPilotPolling(db,scope,"b",0));
  await finishPilotPolling(db,scope,"a",120000);
  db.setNow(119999);assert.equal(await claimPilotPolling(db,scope,"b"),false);
  db.setNow(120000);assert.equal(await claimPilotPolling(db,scope,"b"),true);
});
test("duplicate clicks and workers send ready once; DSP waits for RTP",async()=>{
  const db=fake();
  await Promise.all([requestPilotCommand(db,scope,"local","external",true),requestPilotCommand(db,scope,"local","external",true)]);
  await Promise.all([advance(db),advance(db)]);
  assert.deepEqual(db.calls,["ready"]);
  await advance(db);assert.deepEqual(db.calls,["ready"]);
  db.setStage("ready");await Promise.all([advance(db),advance(db)]);
  assert.deepEqual(db.calls,["ready","dispatch"]);
  db.setStage("dispatched");await advance(db);
  assert.equal(db.commands.get("dispatch").state,"observed");
});
test("uncertain ready response does not resend; event can reconcile",async()=>{
  const db=fake();await requestPilotCommand(db,scope,"local","external",true);
  await assert.rejects(advance(db,{ready:async()=>{db.calls.push("ready");throw Object.assign(Error("timeout"),{retryAfterMs:90000});}}));
  await advance(db);assert.deepEqual(db.calls,["ready"]);
  db.setStage("ready");await advance(db);assert.deepEqual(db.calls,["ready","dispatch"]);
});
test("uncertain dispatch response never resends",async()=>{
  const db=fake();db.setStage("ready");await requestPilotCommand(db,scope,"local","external",true);
  await assert.rejects(advance(db,{dispatch:async()=>{db.calls.push("dispatch");throw Error("lost");}}));
  await advance(db);assert.deepEqual(db.calls,["dispatch"]);
});
test("cancelled or non-own orders are blocked by persistence",async()=>{
  const db=fake();db.setStage("blocked");assert.equal(await requestPilotCommand(db,scope,"local","external",true),"blocked");await advance(db);assert.deepEqual(db.calls,[]);
});
test("lost claim response fails closed before provider",async()=>{
  const db=fake();await requestPilotCommand(db,scope,"local","external",true);
  const original=db.rpc;db.rpc=async(name,args)=>{const response=await original(name,args);if(name==="ifood_pilot_claim_command")throw Error("lost SQL response");return response;};
  await assert.rejects(advance(db));db.rpc=original;await advance(db);assert.deepEqual(db.calls,[]);
});
test("Retry-After extracted without inventing delay",()=>{
  assert.equal(retryDelay({retryAfterMs:125000}),125000);assert.equal(retryDelay({retryAfterMs:NaN}),0);assert.equal(retryDelay(Error("timeout")),0);
});
test("interrupted worker preserves original lease and stale completion cannot release a new worker",async()=>{
  const db=fake();assert.equal(await claimPilotPolling(db,scope,"old"),true);
  await finishPilotPolling(db,scope,"old",30000,true);
  db.setNow(30000);assert.equal(await claimPilotPolling(db,scope,"new"),false);
  db.setNow(120000);assert.equal(await claimPilotPolling(db,scope,"new"),true);
  await assert.rejects(finishPilotPolling(db,scope,"old",0));
  assert.equal(await claimPilotPolling(db,scope,"third"),false);
});
test("worker crash after claim blocks until lease expiry",async()=>{
  const db=fake();await claimPilotPolling(db,scope,"crashed");db.setNow(119999);
  assert.equal(await claimPilotPolling(db,scope,"other"),false);
  db.setNow(120000);assert.equal(await claimPilotPolling(db,scope,"other"),true);
});
test("command work stops without provider calls when budget is insufficient",async()=>{
  const db=fake();await requestPilotCommand(db,scope,"local","external",true);
  assert.equal(await advancePilotCommands(db,scope,{ready:async()=>db.calls.push("ready"),dispatch:async()=>db.calls.push("dispatch")},new AbortController().signal,()=>false,token),0);
  assert.deepEqual(db.calls,[]);assert.equal(db.commands.get("ready").state,"requested");
});
