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
  const uncertain = { kind: 'uncertain' } as const;
  if (/(?:不含|不包括|排除|除外|待定|待确认|未定|疑似|可能|[?？]|非.{0,4}色|或.{0,4}色|(?:深|浅|亮|哑光|乳|米|银|珍珠|曜石|枪|暖|冷)(?:黑|白|灰)色)/.test(name)) return uncertain;
  const tokens = name.match(/[\p{Script=Han}]色/gu) ?? [];
  if (tokens.some(token => !Object.hasOwn(namedColors, token))) return uncertain;
  const remainder = name.replace(/白色|黑色|灰色/g, '');
  if (/(?:色|白|黑|灰|红|蓝|绿|黄|紫|粉|棕|橙|银|\b(?:white|black|gr[ae]y|red|blue|green|silver|gold|colou?r)\b)/i.test(remainder)) return uncertain;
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
  batchName?: string;
  colorRange?: BatchColorRange;
}

/** Resolved upstream from product and encoded appearance evidence. */
export interface LifecycleGroupEvidence {
  appearance: LifecycleJudgmentStatus;
  colorZero?: ReturnType<typeof inferColorZeroUsage>;
  /** Independently confirmed changes may retain a positive observation outside the announced color. */
  confirmedChanges?: readonly { fromBatchId: string; toBatchId: string; fromCode: string; toCode: string }[];
}

export interface LifecycleGroupComparison {
  batchId: string;
  previousBatchId: string | null;
  prefix: string;
  previous: string[];
  current: string[];
  kind: 'appeared' | 'continued' | 'replacement' | 'restoration'
    | 'possible-absence' | 'confirmation-required';
  judgment: LifecycleJudgmentStatus;
  reasons: string[];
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

function isReadableBatch(batch: OrderedBatchInput, hasInvalidCodes: boolean): boolean {
  return batch.integrity?.traversal === 'complete' && batch.integrity.present === true
    && batch.integrity.unresolvedFiles === 0 && !hasInvalidCodes;
}

function colorApplicability(code: ParsedDrawingCode, range: BatchColorRange,
  present: boolean, evidence?: LifecycleGroupEvidence): 'applies' | 'outside' | 'unknown' {
  const color = classifyLifecycleDrawingColor(code);
  if (range.kind === 'uncertain' || color === 'unknown') return 'unknown';
  if (color === 'white-or-shared' && evidence?.colorZero?.judgment === 'confirmation-required') return 'unknown';
  if (range.kind === 'all') return 'applies';
  if (color === 'black-only') return range.colors.includes('black') ? 'applies' : 'outside';
  if (color === 'gray-only') return range.colors.includes('gray') ? 'applies' : 'outside';
  if (range.colors.includes('white') || evidence?.colorZero?.usage === 'shared') return 'applies';
  if (evidence?.colorZero?.usage === 'white-only') return 'outside';
  // Actual presence supports positive same-prefix comparison in both IM12 batches.
  return present ? 'applies' : 'unknown';
}

/** Input is one product's history in verified business order. Results never apply business states. */
export function compareOrderedLifecycleBatches(batches: readonly OrderedBatchInput[],
  evidenceByPrefix: Readonly<Record<string, LifecycleGroupEvidence>> = {}) {
  const seenBatchIds = new Set<string>();
  if (batches.some(batch => {
    if (!batch.batchId || seenBatchIds.has(batch.batchId)) return true;
    seenBatchIds.add(batch.batchId);
    return false;
  })) throw new Error('批次身份为空或重复');

  const comparisons: LifecycleGroupComparison[] = [];
  const invalid: Array<{ batchId: string; codes: string[] }> = [];
  const replacedCodes = new Set<string>();
  const lastQualified = new Map<string, { batchId: string; code: ParsedDrawingCode }>();
  const conflicts = new Set<string>();
  const batchCounts: Array<{ batchId: string; uniqueCodes: number; multiVersionGroups: number; integrity: BatchIntegrityEvidence | null }> = [];
  let previous = groupLifecycleCodes([]);
  for (const [index, batch] of batches.entries()) {
    const current = groupLifecycleCodes(batch.codes);
    if (current.invalidCodes.length) invalid.push({ batchId: batch.batchId, codes: current.invalidCodes });
    const groups = [...current.groups.values()];
    batchCounts.push({ batchId: batch.batchId,
      uniqueCodes: groups.reduce((count, group) => count + group.length, 0),
      multiVersionGroups: groups.filter(group => group.length > 1).length, integrity: batch.integrity ?? null });
    const readable = isReadableBatch(batch, current.invalidCodes.length > 0);
    const range = batch.colorRange ?? (batch.batchName ? resolveBatchColorRange(batch.batchName) : { kind: 'uncertain' });

    for (const prefix of new Set([...previous.groups.keys(), ...current.groups.keys()])) {
      const previousGroup = previous.groups.get(prefix) ?? [];
      const currentGroup = current.groups.get(prefix) ?? [];
      const prior = lastQualified.get(prefix);
      const multiple = previousGroup.length > 1 || currentGroup.length > 1;
      if (currentGroup.length > 1) conflicts.add(prefix);
      // Keep immediate conflict facts, and compare against qualified usage across gaps.
      const before = prior && !multiple ? [prior.code] : previousGroup;
      const after = currentGroup;
      const evidence = evidenceByPrefix[prefix];
      const reasons: string[] = [];
      let kind: LifecycleGroupComparison['kind'];
      if (multiple) kind = 'confirmation-required';
      else if (!after.length) kind = 'possible-absence';
      else if (before[0]?.fullCode === after[0].fullCode) kind = 'continued';
      else if (replacedCodes.has(after[0].fullCode)) kind = 'restoration';
      else kind = before.length ? 'replacement' : 'appeared';

      if (!readable) reasons.push('batch-readability-unverified');
      const knownMaterialMode = batch.integrity?.materialMode === 'complete-set'
        || batch.integrity?.materialMode === 'changes-only';
      if (after.length && !knownMaterialMode) reasons.push('batch-material-mode-unverified');
      if (before.length && !prior) reasons.push('prior-batch-unverified');
      if (conflicts.has(prefix)) reasons.push('group-version-conflict');
      if (evidence?.appearance !== 'determined') reasons.push(
        evidence?.appearance === 'confirmation-required' ? 'appearance-conflict' : 'appearance-unverified');
      const scope = colorApplicability(after[0] ?? before[0], range, after.length > 0, evidence);
      const confirmedChange = scope === 'outside' && kind === 'replacement' && prior
        && evidence?.confirmedChanges?.some(change => change.fromBatchId === prior.batchId
          && change.toBatchId === batch.batchId && change.fromCode === prior.code.fullCode && change.toCode === after[0].fullCode);
      const applicability = confirmedChange ? 'applies' : scope;
      if (applicability !== 'applies') reasons.push(applicability === 'outside' ? 'outside-color-scope' : 'color-scope-unverified');

      if (kind === 'possible-absence') {
        if (batch.integrity?.materialMode !== 'complete-set') reasons.push('absence-mode-unverified');
        if (!groups.length) reasons.push('empty-batch-requires-confirmation');
        reasons.push('absence-diagnostic-only');
      }
      const judgment = kind === 'confirmation-required' || conflicts.has(prefix) || evidence?.appearance === 'confirmation-required'
        ? 'confirmation-required' : reasons.length ? 'undetermined' : 'determined';

      const eligiblePositive = after.length === 1 && readable && knownMaterialMode && !conflicts.has(prefix)
        && evidence?.appearance === 'determined' && applicability === 'applies';
      if (eligiblePositive && (judgment === 'determined' || !prior)) {
        if (judgment === 'determined' && (kind === 'replacement' || kind === 'restoration') && before.length) {
          replacedCodes.add(before[0].fullCode);
        }
        if (kind === 'restoration') replacedCodes.delete(after[0].fullCode);
        lastQualified.set(prefix, { batchId: batch.batchId, code: after[0] });
      }
      comparisons.push({ batchId: batch.batchId,
        previousBatchId: prior && !multiple ? prior.batchId : batches[index - 1]?.batchId ?? null,
        prefix, previous: before.map(code => code.fullCode), current: after.map(code => code.fullCode),
        kind, judgment, reasons });
    }
    previous = current;
  }
  return { comparisons, invalid, batchCounts };
}
