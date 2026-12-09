import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {
  compareOrderedLifecycleBatches,inferColorZeroUsage,resolveBatchColorRange,
} from '../../src/core/drawings/drawing-lifecycle-v3-core';

const samples=JSON.parse(readFileSync('tests/fixtures/lifecycle-v3-audit-excerpts.json','utf8')) as {
  im12:{oldName:string;newName:string;before:string[];after:string[]};
  zu60:string;
};

it('uses audited IM12 same-prefix replacement evidence independently of named batch color',()=>{
  const {im12}=samples;
  const verifiedTraversal = {traversal:'complete',materialMode:'complete-set',unresolvedFiles:0,present:true} as const;
  const batches = [{batchId:'before',batchName:im12.oldName,codes:im12.before},
    {batchId:'after',batchName:im12.newName,codes:im12.after}];
  const appearanceEvidence = Object.fromEntries(im12.before.map((code,index)=>[code.slice(0,-3),{
    appearance:'determined',
    confirmedChanges:[{fromBatchId:'before',toBatchId:'after',fromCode:code,toCode:im12.after[index]}],
  } as const]));
  const compare = (input: typeof batches) => compareOrderedLifecycleBatches(input,appearanceEvidence)
    .comparisons.filter(row=>row.batchId==='after');
  expect(compare(batches).map(row=>[row.kind,row.judgment])).toEqual(Array(6).fill(['replacement','undetermined']));
  // Controlled positive case, not a claim that the CSV excerpts certify traversal.
  const qualified = batches.map(batch=>({...batch,integrity:verifiedTraversal}));
  expect(compare(qualified).map(row=>[row.kind,row.judgment])).toEqual(Array(6).fill(['replacement','determined']));
  expect(inferColorZeroUsage([
    {batchId:'before',range:resolveBatchColorRange(im12.oldName),present:true},
    {batchId:'after',range:resolveBatchColorRange(im12.newName),present:true},
  ]).usage).toBe('shared');
});

it('keeps audited ZU60 negative-only evidence diagnostic',()=>{
  const absence=compareOrderedLifecycleBatches([{batchId:'ZU60-before',codes:[samples.zu60]},
    {batchId:'ZU60-after',codes:[]}]);
  expect(absence.comparisons.at(-1)?.kind).toBe('possible-absence');
});
