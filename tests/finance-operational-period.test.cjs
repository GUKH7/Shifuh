const test=require('node:test');
const assert=require('node:assert/strict');
const {realMonths,lastDay,canCloseMonth,sourceSales}=require('../src/features/finance/operational-period.ts');
test('rolling competencies cross year and include next month',()=>{assert.deepEqual(realMonths('2027-11','2028-01-05'),['2027-11','2027-12','2028-01','2028-02']);assert.equal(lastDay('2028-02'),'2028-02-29');});
test('invalid dates and unbounded windows fail closed',()=>{assert.throws(()=>realMonths('2027-03','2027-02-28'));assert.throws(()=>realMonths('2027-01','2027-02-30'));assert.throws(()=>realMonths('2020-01','2027-02-01'));assert.equal(canCloseMonth('2027-02','2027-02-28'),false);assert.equal(canCloseMonth('2027-02','2027-03-01'),true);});
test('source sales validation distinguishes zero from unavailable',()=>{assert.deepEqual(sourceSales({cents:0,count:0}),{cents:0,count:0});assert.throws(()=>sourceSales(null));assert.throws(()=>sourceSales({cents:1.5,count:1}));assert.throws(()=>sourceSales({cents:-1,count:1}));assert.throws(()=>sourceSales({cents:100000001,count:1}));});
