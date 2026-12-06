const test = require('node:test');
const assert = require('node:assert/strict');
const {normalizeBills} = require('../src/features/finance/normalized-payload.ts');
const base = {id:'rent-2027-01',actual:300000,settled:false};
test('materializes optional columns without modifying the bill',()=>{
  assert.deepEqual(normalizeBills([base]),[{...base,paid:0,locked:false}]);
  assert.equal(base.paid,undefined);
  assert.deepEqual(normalizeBills([{...base,actual:null}])[0].actual,null);
});
test('preserves partial and retained settlements',()=>{
  assert.equal(normalizeBills([{...base,paid:100000}])[0].paid,100000);
  assert.equal(normalizeBills([{...base,paid:300000,settled:true,locked:true}])[0].locked,true);
});
test('rejects duplicate, inconsistent or excessive payloads',()=>{
  assert.throws(()=>normalizeBills([base,base]));
  assert.throws(()=>normalizeBills([{...base,paid:300001}]));
  assert.throws(()=>normalizeBills([{...base,actual:null,paid:1}]));
  assert.throws(()=>normalizeBills([{...base,settled:true}]));
  assert.throws(()=>normalizeBills([{...base,paid:0.5}]));
  assert.throws(()=>normalizeBills(Array.from({length:901},(_,i)=>({...base,id:String(i)}))));
});
