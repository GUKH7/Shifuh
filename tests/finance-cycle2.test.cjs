const test=require('node:test');
const assert=require('node:assert/strict');
const {partialSettlement,reversal,linkedOrder,monthlyClosing,outstanding,isLocalFinance}=require('../src/features/finance/cycle2.ts');
const bill={id:'rent',kind:'expense',categoryId:'rent',description:'Aluguel fictício',actual:10000,settled:false,estimate:9000};
test('partial and full settlement, overpayment rejected',()=>{const a=partialSettlement(bill,3000,'p1','cash','2026-12-05');assert.equal(outstanding(a.bill),7000);assert.equal(a.bill.settled,false);assert.throws(()=>partialSettlement(a.bill,7001,'p2','cash','2026-12-06'));const b=partialSettlement(a.bill,7000,'p2','cash','2026-12-06');assert.equal(b.bill.settled,true);assert.throws(()=>partialSettlement(b.bill,1,'p3','cash','2026-12-06'));});
test('reversal restores pending amount and cannot repeat',()=>{const a=partialSettlement(bill,3000,'p1','cash','2026-12-05');const r=reversal(a.bill,a.movement,[a.movement],'r1','2027-01-01');assert.equal(outstanding(r.bill),10000);assert.equal(r.movement.reversalOf,'p1');assert.equal(r.movement.kind,'expense');assert.throws(()=>reversal(a.bill,a.movement,[a.movement,r.movement],'r2','2027-01-02'));});
test('net payout and duplicate order protection',()=>{const o=linkedOrder([],{id:'fake-1',month:'2026-12',gross:10000,fees:2000,dueDay:31});assert.equal(o.net,8000);assert.throws(()=>linkedOrder([o],o));assert.throws(()=>linkedOrder([],{...o,fees:10000}));});
test('closing counts gross and expenses once, not receivables',()=>{const o=linkedOrder([],{id:'fake-1',month:'2026-12',gross:10000,fees:2000,dueDay:31});const a={salesToDate:20000,budgetRevenue:22000,elapsedDays:26,operatingDays:26};const rows=[bill,{...bill,id:'fee',actual:2000,estimate:2000,settled:true},{...bill,id:'net',kind:'income',actual:8000}];const r=monthlyClosing('2026-12',rows,[o],a,true);assert.equal(r.result,8000);assert.equal(r.fees,2000);assert.equal(r.margin,40);assert.throws(()=>monthlyClosing('2026-12',rows,[o],{...a,salesToDate:9999},true));assert.throws(()=>monthlyClosing('2026-12',[{...bill,actual:null}],[o],a,true));assert.throws(()=>monthlyClosing('2026-12',rows,[o],a,false));});
test('local only gate rejects remote API, host and disabled switch',()=>{assert.equal(isLocalFinance('http://127.0.0.1:54321','localhost','1'),true);for(const api of ['https://example.supabase.co','http://127.0.0.1:54321.evil.com','http://localhost:54322','http://127.0.0.1:54321/'])assert.equal(isLocalFinance(api,'localhost','1'),false);assert.equal(isLocalFinance('http://localhost:54321','example.com','1'),false);assert.equal(isLocalFinance('http://localhost:54321','localhost',undefined),false);});

const {addMovement,cashReport,demoLedger}=require('../src/features/finance/ledger.ts');
const {demoPlan,monthlyBills,saveBill,confirmBill,projectMonth}=require('../src/features/finance/planning.ts');
test('partial and compensating reversal integrate with original ledger and plan',()=>{
 const plan=demoPlan(),rent=monthlyBills(plan,'2026-12').find(b=>b.ruleId==='rent');
 const p=partialSettlement(rent,100000,'partial-1','bank','2026-12-05');
 const ledger=addMovement(demoLedger(),p.movement);
 const next=saveBill(plan,p.bill);
 const a={budgetRevenue:6000000,salesToDate:4000000,elapsedDays:20,operatingDays:30,targetMargin:20,ticketCents:3500};
 assert.equal(projectMonth(monthlyBills(next,'2026-12'),a).payable,projectMonth(monthlyBills(plan,'2026-12'),a).payable-100000);
 assert.throws(()=>confirmBill(next,'2026-12',rent.id,50000));
 assert.equal(cashReport(ledger,'2026-12-01','2026-12-05').expense,130000);
 const r=reversal(p.bill,p.movement,ledger.movements,'reverse-1','2026-12-06');
 const reversed=addMovement(ledger,r.movement);
 assert.equal(cashReport(reversed,'2026-12-01','2026-12-06').expense,30000);
 assert.equal(cashReport(reversed,'2026-12-01','2026-12-06').balance,770000);
 assert.throws(()=>addMovement(reversed,{...r.movement,id:'reverse-2'}));
 assert.equal(outstanding(r.bill),300000);
});
