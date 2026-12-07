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
      {batchId:'1',codes:[A]},{batchId:'2',codes:[B]},{batchId:'3',codes:[A]},
    ]);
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
    for (const n of ['02.红色','02.黑色待定','02.白色（不含黑色）']) {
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
