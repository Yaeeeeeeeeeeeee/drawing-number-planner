// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  classifyLifecycleDrawingColor, compareOrderedLifecycleBatches, groupLifecycleCodes, inferColorZeroUsage,
  parseLifecycleDrawingCode, resolveBatchColorRange,
} from '../../src/core/drawings/drawing-lifecycle-v3-core';

const A = '02.0205.010.0325001';
const B = '02.0205.010.0325002';
const BLACK = '02.0205.011.0325001';
const WHITE = resolveBatchColorRange('02.白色');
const BLACK_RANGE = resolveBatchColorRange('01.黑色');
const integrity = {traversal:'complete', materialMode:'complete-set', unresolvedFiles:0, present:true} as const;
const batch = (batchId: string, codes: string[], batchName = '首批大货') => ({batchId,codes,batchName,integrity});
const confirmed = {appearance:'determined'} as const;
const aPrefix = A.slice(0,-3);
const blackPrefix = BLACK.slice(0,-3);
const known = {[aPrefix]:confirmed,[blackPrefix]:confirmed};

describe('isolated lifecycle code and grouping', () => {
  it('reuses drawing code shape and extracts the complete color-aware prefix', () => {
    expect(parseLifecycleDrawingCode(A)).toMatchObject({brandCode:'02',productSizeCode:'0205',
      appearanceCode:'01',colorCode:'0',mainCategoryCode:'03',projectItemCode:'25',sequence:1,
      prefix:'02.0205.010.0325'});
    expect(parseLifecycleDrawingCode('02.0205.010.0325000')).toBeNull();
    expect(classifyLifecycleDrawingColor(parseLifecycleDrawingCode(A)!)).toBe('white-or-shared');
    expect(classifyLifecycleDrawingColor(parseLifecycleDrawingCode(BLACK)!)).toBe('black-only');
    expect(classifyLifecycleDrawingColor(parseLifecycleDrawingCode('02.0205.017.0325001')!)).toBe('unknown');
    const result = groupLifecycleCodes([A,A,BLACK,'bad']);
    expect([...result.groups.values()].map(group=>group.length)).toEqual([1,1]);
    expect(result.invalidCodes).toEqual(['bad']);
  });

  it('reports replacement and subsequent restoration without ordering by drawing sequence', () => {
    const {comparisons} = compareOrderedLifecycleBatches([
      batch('1',[A]),batch('2',[B]),batch('3',[A]),
    ],known);
    expect(comparisons.map(row=>row.judgment)).toEqual(Array(3).fill('determined'));
    expect(comparisons.map(({kind,previous,current})=>[kind,previous,current])).toEqual([
      ['appeared',[],[A]],['replacement',[A],[B]],['restoration',[B],[A]],
    ]);
  });

  it('isolates a conflicting prefix and never picks the greatest sequence', () => {
    const {comparisons,invalid,batchCounts} = compareOrderedLifecycleBatches([
      {batchId:'1',codes:[A,BLACK]},
      {batchId:'2',codes:[A,A,B,BLACK,'bad']},
      {batchId:'3',codes:[BLACK]},
    ]);
    expect(comparisons.filter(row=>row.kind==='confirmation-required').map(r=>[r.previous,r.current]))
      .toEqual([[[A],[A,B]],[[A,B],[]]]);
    expect(comparisons.filter(row=>row.kind==='continued')).toHaveLength(2);
    expect(invalid).toEqual([{batchId:'2',codes:['bad']}]);
    expect(batchCounts[1]).toEqual({batchId:'2',uniqueCodes:3,multiVersionGroups:1,integrity:null});
  });

  it('reports only possible absence across distinct prefixes and rejects duplicate batch IDs', () => {
    const {comparisons} = compareOrderedLifecycleBatches([
      {batchId:'a',codes:[A]}, {batchId:'b',codes:[BLACK]},
    ]);
    expect(comparisons.filter(row=>row.batchId==='b').map(row=>row.kind)).toEqual(['possible-absence','appeared']);
    expect(()=>compareOrderedLifecycleBatches([{batchId:'a',codes:[]},{batchId:'a',codes:[]}])).toThrow(/重复/);
  });
});

describe('batch color evidence', () => {
  it('distinguishes explicit single, mixed, unlabelled, and uncertain scopes', () => {
    expect(BLACK_RANGE).toEqual({kind:'explicit',colors:['black']});
    expect(resolveBatchColorRange('02.白色三批+黑色首批（20240618）')).toEqual({kind:'explicit',colors:['white','black']});
    expect(resolveBatchColorRange('02.20250304')).toEqual({kind:'all'});
    for (const n of ['02.红色','02.黑色待定','02.白色（不含黑色）','02.珍珠白','02.枪灰色','02.20250101（BLACK）','02.白色或黑色','02.深灰色']) {
      expect(resolveBatchColorRange(n)).toEqual({kind:'uncertain'});
    }
  });

  it('finds shared usage through two single color observations and preserves a conflicting manual result', () => {
    const facts = [{batchId:'a',range:BLACK_RANGE,present:true},{batchId:'b',range:WHITE,present:true}];
    expect(inferColorZeroUsage(facts)).toMatchObject({usage:'shared',judgment:'determined'});
    expect(inferColorZeroUsage(facts,'white-only')).toMatchObject({
      usage:'white-only',judgment:'confirmation-required',manualConflict:true,
    });
  });

  it('requires an externally assessed comparable absence for white-only evidence', () => {
    const whiteFact = {batchId:'a',range:WHITE,present:true};
    const blackMissing = {batchId:'b',range:BLACK_RANGE,present:false};
    expect(inferColorZeroUsage([whiteFact,blackMissing])).toMatchObject({judgment:'undetermined'});
    expect(inferColorZeroUsage([whiteFact,{...blackMissing,comparableAbsence:true}])).toMatchObject({
      usage:'white-only',judgment:'determined',
    });
    expect(inferColorZeroUsage([{...whiteFact,range:resolveBatchColorRange('01.白色+黑色')}]))
      .toMatchObject({judgment:'undetermined'});
  });
});

it('requires confirmation when positive and independently comparable absence evidence disagree', () => {
  const range = resolveBatchColorRange('黑色');
  const evidence = inferColorZeroUsage([
    {batchId:'a',range,present:true},
    {batchId:'b',range,present:false,comparableAbsence:true},
    {batchId:'c',range:resolveBatchColorRange('白色'),present:true},
  ]);
  expect(evidence).toMatchObject({judgment:'confirmation-required',contradictoryEvidence:true,usage:undefined});
});

it('carries incomplete evidence into diagnostics without choosing an integrity threshold', () => {
  const integrity={traversal:'incomplete',materialMode:'undetermined',unresolvedFiles:1,present:null} as const;
  const result=compareOrderedLifecycleBatches([
    {batchId:'1',codes:['02.0701.010.0401001']},{batchId:'2',codes:[],integrity},
  ]);
  expect(result.batchCounts[1]).toMatchObject({integrity,uniqueCodes:0});
  expect(result.comparisons.at(-1)?.kind).toBe('possible-absence');
});


it('keeps incomplete absence diagnostic and recovers against the last qualified version across the gap', () => {
  const {comparisons}=compareOrderedLifecycleBatches([
    batch('1',[A]),batch('2',[B]),
    {...batch('3',[]),integrity:{...integrity,traversal:'incomplete'}},
    batch('4',[A]),
  ],known);
  expect(comparisons[2]).toMatchObject({kind:'possible-absence',judgment:'undetermined',
    reasons:expect.arrayContaining(['batch-readability-unverified','empty-batch-requires-confirmation','absence-diagnostic-only'])});
  expect(comparisons[3]).toMatchObject({kind:'restoration',judgment:'determined',previousBatchId:'2',previous:[B]});
});

it('isolates unresolved conflict across the recovery and lets another group progress', () => {
  const blackNext = BLACK.slice(0,-3)+'002';
  const {comparisons}=compareOrderedLifecycleBatches([
    batch('1',[A,BLACK]),batch('2',[B,BLACK]),batch('3',[A,B,BLACK]),batch('4',[BLACK]),
    batch('5',[A,blackNext]),
  ],known);
  expect(comparisons.find(row=>row.batchId==='5' && row.prefix===aPrefix)).toMatchObject({
    kind:'restoration',judgment:'confirmation-required',previous:[B],reasons:['group-version-conflict'],
  });
  expect(comparisons.find(row=>row.batchId==='5' && row.prefix===blackPrefix)).toMatchObject({
    kind:'replacement',judgment:'determined',
  });
});

it('keeps an incompletely traversed positive replacement provisional without advancing version history', () => {
  const {comparisons}=compareOrderedLifecycleBatches([
    batch('1',[A]),{...batch('2',[B]),integrity:{...integrity,traversal:'incomplete'}},batch('3',[A]),
  ],known);
  expect(comparisons[1]).toMatchObject({kind:'replacement',judgment:'undetermined',reasons:['batch-readability-unverified']});
  expect(comparisons[2]).toMatchObject({kind:'continued',judgment:'determined',previousBatchId:'1'});
});

it('flags missing in an out-of-scope color or changes-only batch and suspends uncertain positive replacements', () => {
  const blackNext = BLACK.slice(0,-3)+'002';
  const {comparisons}=compareOrderedLifecycleBatches([
    batch('1',[BLACK],'黑色'),{...batch('2',[A],'白色'),integrity:{...integrity,materialMode:'changes-only'}},
    batch('3',[blackNext],'浅黑色'),batch('4',[blackNext],'黑色'),
  ],known);
  expect(comparisons.find(row=>row.batchId==='2' && row.prefix===blackPrefix)).toMatchObject({
    kind:'possible-absence',judgment:'undetermined',reasons:['outside-color-scope','absence-mode-unverified','absence-diagnostic-only'],
  });
  expect(comparisons.find(row=>row.batchId==='3' && row.prefix===blackPrefix)).toMatchObject({
    kind:'replacement',judgment:'undetermined',reasons:['color-scope-unverified'],
  });
  expect(comparisons.at(-1)).toMatchObject({kind:'replacement',judgment:'determined',previousBatchId:'1'});
});

it('requires appearance evidence and defers color-zero absence in a different single-color scope', () => {
  const {comparisons}=compareOrderedLifecycleBatches([
    batch('1',[A],'白色'),batch('2',[BLACK],'黑色'),
  ],{[aPrefix]:confirmed});
  expect(comparisons.find(row=>row.batchId==='2' && row.prefix===aPrefix)).toMatchObject({
    kind:'possible-absence',judgment:'undetermined',reasons:['color-scope-unverified','absence-diagnostic-only'],
  });
  expect(comparisons.at(-1)).toMatchObject({judgment:'undetermined',reasons:['appearance-unverified']});
  const conflicting=compareOrderedLifecycleBatches([batch('1',[A])],{[aPrefix]:{appearance:'confirmation-required'}});
  expect(conflicting.comparisons[0]).toMatchObject({judgment:'confirmation-required',reasons:['appearance-conflict']});
});

it('does not qualify a replacement when the material mode or earlier traversal is unverified', () => {
  const modeUnknown = {...batch('2',[B]),integrity:{...integrity,materialMode:'undetermined' as const}};
  const priorIncomplete = {...batch('1',[A]),integrity:{...integrity,present:null}};
  expect(compareOrderedLifecycleBatches([batch('1',[A]),modeUnknown],known).comparisons[1])
    .toMatchObject({kind:'replacement',judgment:'undetermined',reasons:['batch-material-mode-unverified']});
  expect(compareOrderedLifecycleBatches([priorIncomplete,batch('2',[B])],known).comparisons[1])
    .toMatchObject({kind:'replacement',judgment:'undetermined',reasons:['prior-batch-unverified']});
});
