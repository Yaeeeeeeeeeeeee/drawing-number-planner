import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {
  compareOrderedLifecycleBatches,groupLifecycleCodes,inferColorZeroUsage,resolveBatchColorRange,
} from '../../src/core/drawings/drawing-lifecycle-v3-core';

const samples=JSON.parse(readFileSync('tests/fixtures/lifecycle-v3-audit-excerpts.json','utf8')) as {
  im12:{oldName:string;newName:string;before:string[];after:string[]};
  zu100:string[];zu60:string;
};

it('uses audited IM12 same-prefix replacement evidence independently of named batch color',()=>{
  const {im12}=samples;
  const comparisons=compareOrderedLifecycleBatches([
    {batchId:'before',codes:im12.before},{batchId:'after',codes:im12.after},
  ]).comparisons.filter(r=>r.batchId==='after');
  expect(comparisons.map(r=>r.kind)).toEqual(Array(6).fill('replacement'));
  expect(inferColorZeroUsage([
    {batchId:'before',range:resolveBatchColorRange(im12.oldName),present:true},
    {batchId:'after',range:resolveBatchColorRange(im12.newName),present:true},
  ]).usage).toBe('shared');
});

it('keeps the audited ZU100 ambiguity and ZU60 negative-only evidence as independent diagnostics',()=>{
  const conflict=compareOrderedLifecycleBatches([{batchId:'ZU100',codes:samples.zu100}]);
  expect(conflict.comparisons[0]).toMatchObject({kind:'confirmation-required',current:samples.zu100});
  const absence=compareOrderedLifecycleBatches([{batchId:'ZU60-before',codes:[samples.zu60]},
    {batchId:'ZU60-after',codes:[]}]);
  expect(absence.comparisons.at(-1)?.kind).toBe('possible-absence');
  expect(groupLifecycleCodes(samples.zu100).groups.size).toBe(1);
});
