import test from 'node:test';
import assert from 'node:assert/strict';
import {readNumber, calculate} from '../hausbudget/rechner.js';

const fixture = {rent:1100, savings:1500, extra:350, buffer:400, build:450000, land:0, cash:50000,
  apr:4, repay:2, years:10, loss:1000, overrun:15, nextApr:6};
const run = changes => calculate({...fixture, ...changes});
const near = (a,b) => assert.ok(Math.abs(a-b)<0.001, a+' vs '+b);
test('Deutsche Zahleneingabe, negative Ersparnis und Prozentwerte', () => {
  assert.equal(readNumber('1.234.567,89 €'),1234567.89);
  assert.equal(readNumber('-20,2'),-20.2);
  assert.equal(readNumber('4.25 %',true),4.25);
  for(const s of ['1.00.000','1.2.3','','1e5','42€42','NaN'])assert.ok(Number.isNaN(readNumber(s)));
});
test('Übernahme des Beispiels und der Budgetgrenzen', () => {
  const c=run();
  assert.equal(c.credit,400000);
  assert.equal(c.base.monthly,2000);
  assert.equal(c.free,250);
  assert.equal(c.gap,-150);
  assert.deepEqual(c.budgets.map(b=>b.limit),[380000,420000,500000]);
  assert.equal(Math.round(c.base.debt),301833);
  near(c.base.rows.reduce((a,b)=>a+b.repaid,0)+c.base.debt,c.credit);
  near(c.base.rows.reduce((a,b)=>a+b.interest+b.repaid,0),240000);
});
test('Detailliertes Budget und separat offener Grundstückspreis',()=>{
  const c=run({detailed:true,net1:3200,net2:1800,expenses:2100,running:650,land:10000});
  assert.equal(c.available,2250);
  assert.equal(c.credit,410000);
  near(c.scenarios[1].rate,2387.50);
  near(c.scenarios[0].free,-800);
});
test('Anschlussrate zahlt Restschuld bis zum selben Endmonat zurück',()=>{
  for(const apr of [0,2,4,5.75]) for(const nextApr of [0,4,6,9]){
    const c=run({apr,nextApr});
    let balance=c.base.debt;
    for(let i=120;i<c.base.term;i++) balance=balance*(1+nextApr/1200)-c.scenarios[2].rate;
    near(balance,0);
    near((c.scenarios[3].rate/c.scenarios[2].rate),467500/400000);
    near(c.scenarios[3].free,1250-c.scenarios[3].rate);
  }
});
test('Kein Kredit, vorzeitige Tilgung und fehlender Puffer',()=>{
  const c=run({cash:450000});
  assert.equal(c.base.debt,0);
  assert.equal(c.base.monthly,0);
  assert.equal(c.scenarios[2].rate,0);
  assert.ok(c.scenarios[1].rate>0);
  assert.equal(run({repay:12}).base.debt,0);
  assert.equal(run({repay:12}).scenarios[2].rate,0);
  assert.equal(run({rent:0,savings:100}).budgets[1].limit,null);
  assert.equal(run({apr:0,repay:10}).base.debt,0);
});
