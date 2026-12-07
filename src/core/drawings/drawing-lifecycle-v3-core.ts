import { parseDrawingCode, type ParsedDrawingCode } from './drawing-code.js';

export { parseDrawingCode as parseLifecycleDrawingCode };

export type BusinessStatus = 'reserved' | 'active' | 'voided' | 'inactive';
export type LifecycleVersionStatus = 'current' | 'replaced' | 'cancelled';
export type LifecycleJudgmentStatus = 'determined' | 'undetermined' | 'confirmation-required';

export type ProductionColor = 'white' | 'black' | 'gray';
export type DrawingColorEvidence = 'white-or-shared' | 'black-only' | 'gray-only' | 'unknown';

export function classifyLifecycleDrawingColor(code: ParsedDrawingCode): DrawingColorEvidence {
  switch (code.colorCode) {
    case '0': return 'white-or-shared';
    case '1': return 'black-only';
    case '2': return 'gray-only';
    default: return 'unknown';
  }
}
export type BatchColorRange =
  | { kind: 'explicit'; colors: readonly ProductionColor[] }
  | { kind: 'all' }
  | { kind: 'uncertain' };

const namedColors: Readonly<Record<string, ProductionColor>> = {
  白色: 'white', 黑色: 'black', 灰色: 'gray',
};

export function resolveBatchColorRange(name: string): BatchColorRange {
  if (/(?:不含|不包括|排除|除外|待定|待确认|未定|疑似|可能|[?？]|非(?:黑|白|灰)色)/.test(name)) {
    return { kind: 'uncertain' };
  }
  const tokens = name.match(/[\p{Script=Han}]色/gu) ?? [];
  if (tokens.some(token => !Object.hasOwn(namedColors, token))) return { kind: 'uncertain' };
  const colors = [...new Set(tokens.map(token => namedColors[token]))];
  return colors.length ? { kind: 'explicit', colors } : { kind: 'all' };
}

export type ColorZeroUsage = 'shared' | 'white-only';

export interface ColorPresence {
  batchId: string;
  range: BatchColorRange;
  present: boolean;
  /** An independently accepted comparison, supplied by the caller. */
  comparableAbsence?: boolean;
}

export function inferColorZeroUsage(facts: readonly ColorPresence[], manual?: ColorZeroUsage) {
  const positiveColors = new Set<ProductionColor>();
  const absentColors = new Set<ProductionColor>();
  for (const fact of facts) {
    if (fact.range.kind !== 'explicit' || fact.range.colors.length !== 1) continue;
    const [color] = fact.range.colors;
    if (fact.present) positiveColors.add(color);
    if (!fact.present && fact.comparableAbsence) absentColors.add(color);
  }

  const nonWhiteSeen = positiveColors.has('black') || positiveColors.has('gray');
  const observed = positiveColors.size > 1 ? 'shared'
    : positiveColors.has('white') && (absentColors.has('black') || absentColors.has('gray'))
      ? 'white-only' : undefined;
  const contradictoryEvidence = [...positiveColors].some(color=>absentColors.has(color));
  const manualConflict = (manual === 'white-only' && nonWhiteSeen)
    || (manual === 'shared' && observed === 'white-only');
  const judgment: LifecycleJudgmentStatus = manualConflict || contradictoryEvidence ? 'confirmation-required'
    : observed || manual ? 'determined' : 'undetermined';
  return { usage: manual ?? (contradictoryEvidence ? undefined : observed), judgment, manualConflict, contradictoryEvidence,
    positiveColors: [...positiveColors], comparableAbsentColors: [...absentColors] };
}

/** Input supplied by an independently verified caller. Absence is a diagnostic until stage 3. */
export interface BatchIntegrityEvidence {
  traversal: 'complete' | 'incomplete' | 'unknown';
  materialMode: 'complete-set' | 'changes-only' | 'undetermined';
  unresolvedFiles: number | null;
  present: boolean | null;
}

export interface OrderedBatchInput {
  batchId: string;
  codes: readonly string[];
  integrity?: BatchIntegrityEvidence;
}

export interface LifecycleGroupComparison {
  batchId: string;
  previousBatchId: string | null;
  prefix: string;
  previous: string[];
  current: string[];
  kind: 'appeared' | 'continued' | 'replacement' | 'restoration'
    | 'possible-absence' | 'confirmation-required';
}

export function groupLifecycleCodes(codes: readonly string[]) {
  const groups = new Map<string, ParsedDrawingCode[]>();
  const invalidCodes: string[] = [];
  for (const code of new Set(codes)) {
    const parsed = parseDrawingCode(code);
    if (!parsed) {
      invalidCodes.push(code);
      continue;
    }
    const group = groups.get(parsed.prefix) ?? [];
    group.push(parsed);
    groups.set(parsed.prefix, group);
  }
  return { groups, invalidCodes };
}

/** Input is one product's history in verified business order. */
export function compareOrderedLifecycleBatches(batches: readonly OrderedBatchInput[]) {
  const seenBatchIds = new Set<string>();
  if (batches.some(batch => {
    if (!batch.batchId || seenBatchIds.has(batch.batchId)) return true;
    seenBatchIds.add(batch.batchId);
    return false;
  })) throw new Error('批次身份为空或重复');

  const comparisons: LifecycleGroupComparison[] = [];
  const invalid: Array<{ batchId: string; codes: string[] }> = [];
  const replacedCodes = new Set<string>();
  const batchCounts: Array<{ batchId: string; uniqueCodes: number; multiVersionGroups: number; integrity: BatchIntegrityEvidence | null }> = [];
  let previous = groupLifecycleCodes([]);
  for (const [index, batch] of batches.entries()) {
    const current = groupLifecycleCodes(batch.codes);
    if (current.invalidCodes.length) invalid.push({ batchId: batch.batchId, codes: current.invalidCodes });
    const groups = [...current.groups.values()];
    batchCounts.push({ batchId: batch.batchId,
      uniqueCodes: groups.reduce((count, group) => count + group.length, 0),
      multiVersionGroups: groups.filter(group => group.length > 1).length, integrity:batch.integrity ?? null });


    for (const prefix of new Set([...previous.groups.keys(), ...current.groups.keys()])) {
      const before = (previous.groups.get(prefix) ?? []).map(code => code.fullCode);
      const after = (current.groups.get(prefix) ?? []).map(code => code.fullCode);
      let kind: LifecycleGroupComparison['kind'];
      if (before.length > 1 || after.length > 1) kind = 'confirmation-required';
      else if (!after.length) kind = 'possible-absence';
      else if (before[0] === after[0]) kind = 'continued';
      else if (replacedCodes.has(after[0])) kind = 'restoration';
      else kind = before.length ? 'replacement' : 'appeared';

      if ((kind === 'replacement' || kind === 'restoration') && before.length) replacedCodes.add(before[0]);
      if (kind === 'restoration') replacedCodes.delete(after[0]);
      comparisons.push({ batchId: batch.batchId, previousBatchId: batches[index - 1]?.batchId ?? null,
        prefix, previous: before, current: after, kind });
    }
    previous = current;
  }
  return { comparisons, invalid, batchCounts };
}
