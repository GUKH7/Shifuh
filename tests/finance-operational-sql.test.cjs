const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const sql=fs.readFileSync(path.join(__dirname,"../docs/architecture/finance-operational-candidate.sql"),"utf8");
test("operational candidate has five complete dynamic month constraints",()=>{
  const d=String.fromCharCode(36);
  const pattern="^[0-9]{4}-(0[1-9]|1[0-2])"+d;
  const fields=sql.split("\n").filter(l=>/^ "(firstMonth|month)" text not null check/.test(l));
  assert.equal(fields.length,5);
  for(const line of fields)assert.ok(line.includes("~ '"+pattern+"'"),line);
  assert.ok(!/2026-12|2027-01|2027-02/.test(sql));
});
function validateFunctionBoundaries(source){
 const lines=source.replace(/\r\n/g, "\n").split("\n");
 const begins=lines.map((line,i)=>({line,i})).filter(x=>x.line.startsWith("create function "));
 if(begins.length!==8)throw Error("Expected eight function definitions");
 const seen=new Set();let plCount=0,wrapperCount=0;
 for(let j=0;j<begins.length;j++){
  const {line,i}=begins[j],stop=begins[j+1]?.i??lines.length;
  if(line.includes("language plpgsql")){
   const tag=line.slice(line.lastIndexOf(" as ")+4);
   if(!/^\$finance_[a-z]+\$$/.test(tag)||seen.has(tag))throw Error("Invalid or reused delimiter: "+line);
   seen.add(tag);plCount++;
   const segment=lines.slice(i+1,stop);
   const ends=segment.filter(l=>/^\$[A-Za-z_]*\$;$/.test(l));
   if(ends.length!==1||ends[0]!==tag+";")throw Error("Mismatched function delimiter: "+line);
   const index=segment.indexOf(tag+";");
   if(segment[index-1]!=="end;")throw Error("Missing function terminator: "+line);
   const whole=lines.slice(i,i+index+2).join("\n");
   if(whole.split(tag).length!==3)throw Error("Unexpected embedded delimiter: "+line);
  }else if(line.includes("language sql")){
   const d=String.fromCharCode(36).repeat(2);
   if(line.split(d).length!==3||!line.endsWith(d+";"))throw Error("Invalid wrapper delimiter: "+line);
   wrapperCount++;
  }else throw Error("Unexpected function language");
 }
 if(plCount!==6||wrapperCount!==2)throw Error("Unexpected function counts");
}
test("each operational function has exactly its own paired delimiters",()=>{
  assert.doesNotThrow(()=>validateFunctionBoundaries(sql));
  const d=String.fromCharCode(36);
  const broken=sql.replace(d+"finance_owner"+d+";",()=>d+"finance_save"+d+";");
  assert.notEqual(broken,sql);
  assert.throws(()=>validateFunctionBoundaries(broken),/Mismatched function delimiter/);
});
test("candidate sales function retains source, timezone and authorization",()=>{
  const sales=sql.slice(sql.indexOf("create function finance_operational_private.sales("),sql.indexOf("create function finance_operational_private.save_revision("));
  assert.ok(sales.includes("return jsonb_build_object('cents',cents,'count',n,'orders',refs);"));
  assert.ok(sales.includes("from public.orders"));
  assert.ok(sales.includes("America/Sao_Paulo"));
  assert.ok(sales.includes("o.is_test is distinct from true"));
  assert.ok(sales.includes("revoke all on function finance_operational_private.sales(uuid,text)"));
  assert.ok(sales.includes("::date as order_day,o.created_at"));
  assert.ok(sales.includes("'day',q.order_day"));
  assert.ok(!sales.includes("::date day,"));
});

test("recurrence query uses explicit non-keyword aliases for generated competencies",()=>{
  assert.ok(sql.includes("to_char(g.month_start,'YYYY-MM') as period_month from generate_series("));
  assert.ok(sql.includes("as g(month_start)) as mm"));
  assert.equal((sql.match(/\bmm\.period_month\b/g)||[]).length,3);
  assert.ok(!/\bmm\.month\b/.test(sql));
  assert.ok(!sql.includes("to_char(g,'YYYY-MM') month from"));
});
