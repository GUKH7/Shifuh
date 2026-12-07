import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
if(process.env.FINANCE_LOCAL_E2E!=="1"||!["http://localhost:54321","http://127.0.0.1:54321"].includes(process.env.NEXT_PUBLIC_SUPABASE_URL??""))throw new Error("Finance test requires explicit local Supabase.");
// Fixed loopback only; never consume a remote DB URL or hosted credentials.
for(const file of ["tests/fixtures/finance-local.sql","tests/fixtures/finance-local-rls.sql"]){
 const result=spawnSync("psql",["-X","-v","ON_ERROR_STOP=1","postgresql://postgres:postgres@127.0.0.1:54322/postgres","-f",file],{stdio:"inherit"});
 if(result.error||result.status!==0)throw new Error("Local finance SQL validation failed: "+file);
}
console.log("FINANCE_LOCAL_RLS_OK");

// Exercise the actual authenticated Data API, not a privileged client.
const api=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if(!key||!process.env.E2E_ADMIN_EMAIL||!process.env.E2E_ADMIN_PASSWORD)throw new Error("Local fixture authentication unavailable.");
const client=createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const auth=await client.auth.signInWithPassword({email:process.env.E2E_ADMIN_EMAIL,password:process.env.E2E_ADMIN_PASSWORD});
assert.equal(auth.error,null,"Local fixture login failed");
const own="11111111-1111-4111-8111-111111111111";
const foreign="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const payload={version:1,ledger:{accounts:[],categories:[],movements:[]},plan:{rules:[],bills:[]},assumptions:{},orders:[],closings:[]};
const saved=await client.from("finance_local_snapshots").insert({restaurant_id:own,revision:1,payload});
assert.equal(saved.error,null,"Owner could not append local snapshot");
const read=await client.from("finance_local_snapshots").select("revision,payload").eq("restaurant_id",own).order("revision",{ascending:false}).limit(1).single();
assert.equal(read.error,null,"Owner could not reload local snapshot");
assert.equal(read.data.revision,1);
assert.deepEqual(read.data.payload,payload);
const stale=await client.from("finance_local_snapshots").insert({restaurant_id:own,revision:1,payload});
assert.ok(stale.error,"Duplicate revision was accepted");
const cross=await client.from("finance_local_snapshots").insert({restaurant_id:foreign,revision:1,payload});
assert.ok(cross.error,"Cross-tenant insertion was accepted");
const foreignRead=await client.from("finance_local_snapshots").select("revision").eq("restaurant_id",foreign);
assert.equal(foreignRead.error,null);
assert.deepEqual(foreignRead.data,[]);
await client.auth.signOut();
const anonymous=await client.from("finance_local_snapshots").select("revision");
assert.ok(anonymous.error,"Anonymous table access was accepted");
console.log("FINANCE_LOCAL_API_OK");
