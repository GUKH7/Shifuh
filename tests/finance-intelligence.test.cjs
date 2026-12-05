const test=require('node:test');
const assert=require('node:assert/strict');
const {historyForecast,expenseAnomalies,pendingBills,cashRisk,scenario,recommendations}=require('../src/features/finance/intelligence.ts');
const {reviewDocument,validateDocumentInput}=require('../src/features/finance/document-review.ts');
const closed=(month,revenue,expenses)=>({month,revenue,expenses,result:revenue-expenses,margin:null});
const bill=(overrides={})=>({id:'b1',ruleId:'rent',month:'2027-02',due:'2027-02-10',description:'Aluguel fictício',kind:'expense',nature:'fixed',estimate:100000,actual:100000,settled:false,...overrides});
test('historical baseline requires consecutive prior closings; no future or duplicates',()=>{
 const h=[closed('2026-12',500000,400000),closed('2027-01',700000,420000),closed('2027-02',999999,0)];
 const r=historyForecast(h,'2027-02',650000);assert.equal(r.forecast.revenue,650000);assert.equal(r.forecast.expenses,410000);assert.equal(r.trend.length,2);assert.equal(r.trend[0].margin,20);
 assert.equal(historyForecast([h[0]],'2027-02',0).forecast,null);assert.equal(historyForecast([closed('2026-11',1,0),h[1]],'2027-02',0).forecast,null);assert.throws(()=>historyForecast([h[0],h[0]],'2027-02',0));
});
test('anomalies compare confirmed recurring obligations in closed months',()=>{
 const past=[bill({id:'dec',month:'2026-12',actual:100000}),bill({id:'jan',month:'2027-01',actual:120000})];
 const a=expenseAnomalies([bill({actual:150000}),bill({id:'other',ruleId:'other',actual:900000}),bill({id:'event',nature:'occasional',actual:900000}),bill({id:'unconfirmed',actual:null})],past,['2026-12','2027-01']);
 assert.equal(a.length,1);assert.equal(a[0].baseline,110000);assert.equal(a[0].increase,40000);assert.equal(expenseAnomalies([bill({actual:150000})],past,['2027-01']).length,0);
});
test('due alerts and cash risk honor overdue, partial payments, settled fees, estimates and horizon',()=>{
 const rows=[bill({due:'2027-02-01',paid:30000}),bill({id:'receivable',kind:'income',actual:50000,due:'2027-02-05'}),bill({id:'paid',settled:true,paid:100000}),bill({id:'estimate',actual:null,estimate:20000,due:'2027-02-06'}),bill({id:'later',due:'2027-02-20'})];
 const r=cashRisk(rows,'2027-02-05',7,'2027-02-28',60000,'2027-02-05');assert.equal(r.pending.length,3);assert.equal(r.pending[0].amount,70000);assert.equal(r.pending[0].overdue,true);assert.equal(r.minExpected,-10000);assert.equal(r.minConservative,-30000);assert.equal(r.expected,20000);assert.equal(r.conservative,-30000);assert.equal(r.firstRisk,'2027-02-05');assert.equal(r.end,'2027-02-11');
 assert.throws(()=>cashRisk(rows,'2027-02-05',7,'2027-02-28',60000,'2027-02-06'));assert.throws(()=>pendingBills([rows[0],rows[0]],'2027-02-05','2027-02-11'));assert.equal(cashRisk([], '2027-02-27',30,'2027-02-28',0,null).series.length,2);
});
test('scenarios preserve fixed costs and recommendations are conditional',()=>{
 const s=scenario(100000,30000,40000,-10,25);assert.equal(s.result,10000);assert.equal(s.expenses,80000);assert.equal(scenario(100000,30000,40000,-100,0).margin,null);
 const h=historyForecast([],'2027-02',0);assert.equal(recommendations(h,[],null,10,20).length,2);assert.throws(()=>scenario(1,2,3,101,0));
});
test('document review requires explicit confirmation and valid amount/date; input limit',()=>{
 const draft={description:'Conta fictícia',amountCents:5000,dueDate:'2027-02-28',source:'manual',warnings:[]};
 assert.throws(()=>reviewDocument(draft,false));assert.throws(()=>reviewDocument({...draft,dueDate:'2027-02-30'},true));assert.throws(()=>reviewDocument({...draft,amountCents:null},true));assert.deepEqual(reviewDocument(draft,true),{description:'Conta fictícia',amountCents:5000,dueDate:'2027-02-28'});assert.throws(()=>validateDocumentInput({mime:'image/png',bytes:new Uint8Array(0)}));validateDocumentInput({mime:'application/pdf',bytes:new Uint8Array([1])});
});
