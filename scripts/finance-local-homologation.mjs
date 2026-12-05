import { spawnSync } from "node:child_process";
if(process.env.FINANCE_LOCAL_E2E!=="1"||!["http://localhost:54321","http://127.0.0.1:54321"].includes(process.env.NEXT_PUBLIC_SUPABASE_URL??""))throw new Error("Finance test requires explicit local Supabase.");
// Fixed loopback only; never consume a remote DB URL or hosted credentials.
for(const file of ["tests/fixtures/finance-local.sql","tests/fixtures/finance-local-rls.sql"]){
 const result=spawnSync("psql",["-X","-v","ON_ERROR_STOP=1","postgresql://postgres:postgres@127.0.0.1:54322/postgres","-f",file],{stdio:"inherit"});
 if(result.error||result.status!==0)throw new Error("Local finance SQL validation failed: "+file);
}
console.log("FINANCE_LOCAL_RLS_OK");
