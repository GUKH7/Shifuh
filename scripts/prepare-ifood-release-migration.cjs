"use strict";
// Verify the committed migration installed by local Supabase db reset.
// Never generate a second migration, link a cloud project or apply SQL here.
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
const version="20261201001947";
const filename="20261201001947_ifood_official_pilot_persistence.sql";
const expectedHash="dceabebbef44e6db208ceeac85587702364859a1028b7f6233762efa25ce4b12";
function verifyMigration(psql){
  assert.equal(process.env.IFOOD_PILOT_LOCAL_E2E,"1");
  const api=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  assert.ok(["127.0.0.1","localhost"].includes(api.hostname));
  const status=execFileSync("supabase",["status","-o","env"],{cwd:root,encoding:"utf8"});
  const db=new URL(status.match(/^DB_URL="([^"]+)"$/m)[1]);
  const apiStatus=new URL(status.match(/^API_URL="([^"]+)"$/m)[1]);
  assert.ok(["127.0.0.1","localhost"].includes(db.hostname));
  assert.equal(db.protocol,"postgresql:");assert.equal(db.pathname,"/postgres");assert.equal(db.username,"postgres");assert.equal(db.search,"");
  assert.equal(api.origin,apiStatus.origin);
  const file=path.join(root,"supabase","migrations",filename);
  const content=fs.readFileSync(file);
  assert.equal(createHash("sha256").update(content).digest("hex"),expectedHash,"Migration must match approved artifact #15439000319 byte for byte");
  assert.equal(psql("select count(*) from supabase_migrations.schema_migrations where version='"+version+"';").trim(),"1","Apply via disposable local supabase db reset before testing");
  assert.equal(psql("select count(*) from pg_extension where extname in ('pg_cron','pg_net');").trim(),"2");
  assert.equal(psql("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('ifood_pilot_poll_guard','ifood_pilot_commands') and c.relrowsecurity;").trim(),"2");
  assert.equal(psql("select count(*) from cron.job where jobname like 'shifuh-ifood%';").trim(),"0","Migration must not activate a scheduler");
  if(process.env.GITHUB_ACTIONS==="true"&&process.env.IFOOD_RELEASE_MIGRATION_E2E==="1"){
    const out=path.join(root,"ifood-release-candidate");fs.mkdirSync(out,{recursive:true});
    fs.copyFileSync(file,path.join(out,filename));
  }
  console.log("PILOT_MIGRATION_LOCAL_OK: "+filename+" sha256="+expectedHash+" applied once via local migration history; RLS enabled, no scheduled job");
}
module.exports={verifyMigration};
