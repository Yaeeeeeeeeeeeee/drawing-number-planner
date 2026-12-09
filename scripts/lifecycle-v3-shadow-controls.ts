import assert from 'node:assert/strict';
import {
  compareOrderedLifecycleBatches, resolveBatchColorRange,
  type BatchIntegrityEvidence, type LifecycleGroupEvidence,
} from '../src/core/drawings/drawing-lifecycle-v3-core.js';

const a = '02.0101.010.0201001';
const b = '02.0101.010.0201002';
const black = '02.0101.011.0201001';
const prefix = a.slice(0,-3);
const readable: BatchIntegrityEvidence = {traversal:'complete',materialMode:'complete-set',unresolvedFiles:0,present:true};
const appearance: Record<string,LifecycleGroupEvidence> = {
  [prefix]:{appearance:'determined'},[black.slice(0,-3)]:{appearance:'determined'},
};
const batch = (batchId:string,codes:string[],color='03.首批大货', integrity=readable) => ({
  batchId,codes,batchName:color,integrity,
});
type Rows = ReturnType<typeof compareOrderedLifecycleBatches>['comparisons'];
const result: Record<string, Rows> = {};
function check(name: string, batches: Parameters<typeof compareOrderedLifecycleBatches>[0],
  verify:(rows:Rows)=>void, evidence=appearance) {
  const rows = compareOrderedLifecycleBatches(batches,evidence).comparisons;
  verify(rows);
  result[name]=rows;
}

check('initial-positive-and-replacement-restoration',[batch('a',[a]),batch('b',[b]),batch('c',[a])], rows => {
  assert.deepEqual(rows.map(row=>[row.kind,row.judgment]), [
    ['appeared','determined'],['replacement','determined'],['restoration','determined'],
  ]);
});
check('inaccessible-empty-and-recovery',[batch('a',[a]),batch('b',[b]),
  batch('c',[],'首批',{...readable,traversal:'incomplete',present:false}),batch('d',[a])], rows=>{
  assert.equal(rows[2].kind,'possible-absence');
  assert.equal(rows[2].judgment,'undetermined');
  assert(rows[2].reasons.includes('empty-batch-requires-confirmation'));
  assert.equal(rows[3].previousBatchId,'b');
  assert.equal(rows[3].kind,'restoration');
});
check('unresolved-multiple-candidates',[batch('a',[a]),batch('b',[b]),batch('c',[a,b]),batch('d',[a])], rows=>{
  assert.equal(rows[3].judgment,'confirmation-required');
});
check('unknown-color-range',[batch('a',[a]),batch('b',[b],'02.珍珠白')],rows=>{
  assert.equal(resolveBatchColorRange('02.珍珠白').kind,'uncertain');
  assert(rows[1].reasons.includes('color-scope-unverified'));
  assert.equal(rows[1].judgment,'undetermined');
});
check('unverified-appearance',[batch('a',[a]),batch('b',[b])],rows=>{
  assert(rows.every(row=>row.judgment==='undetermined'));
},{});
check('ambiguity-stays-with-its-group',[batch('a',[a,black]),batch('b',[a,b,black],'02.黑色')],rows=>{
  assert.equal(rows.find(r=>r.batchId==='b'&&r.prefix===prefix)?.judgment,'confirmation-required');
  assert.equal(rows.find(r=>r.batchId==='b'&&r.prefix!==prefix)?.judgment,'determined');
});
check('proof-limits-for-cancellation',[batch('a',[a,black]),batch('b',[black])],rows=>{
  const missing=rows.find(r=>r.kind==='possible-absence');
  assert.equal(missing?.judgment,'undetermined');
  assert.deepEqual(missing?.reasons,['absence-diagnostic-only']);
});
const disabledBusinessState = Object.freeze({code:a,status:'inactive'});
check('projection-does-not-apply-manual-state',[batch('a',[a]),batch('b',[b])],rows=>{
  assert(rows.some(row=>row.kind==='replacement'));
  assert.equal(disabledBusinessState.status,'inactive');
  assert(rows.every(row=>!('businessStatus' in row)));
});
console.log(JSON.stringify({scope:'synthetic controls; evidence is test input, no DB or production scan', result},null,2));
