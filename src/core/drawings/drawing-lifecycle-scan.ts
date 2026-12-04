import { createHash } from 'node:crypto';
import type { PlannerDatabase } from '../../db/database.js';
import { parseMaterialBatch } from '../files/material-batch-parser.js';
import { buildProductDirectory, isProductionChangeDirectory } from '../files/directory-policy.js';
import { toWorkspacePathKey } from '../files/workspace-paths.js';
import { resolveCanonicalProductId } from '../products/appearance-identity.js';
import { resolveLifecycleAppearance } from './drawing-lifecycle-evidence.js';
import { DrawingRepository } from './drawing-repository.js';
import { DrawingLifecycleStore, type VerifiedDrawingBatch } from './drawing-lifecycle-store.js';
import type { BatchDrawing } from './drawing-lifecycle-comparison.js';

interface IndexedFile {
  path: string;
  hash: string | null;
  match: string;
  conversion: string;
  management: string;
  planned: number | null;
  historical: number | null;
}

interface UnconfirmedSlot {
  mainCategoryId?: number | null;
  projectItemId?: number | null;
  versions?: number[];
  reason: string;
}

interface ObservedBatch extends VerifiedDrawingBatch {
  members: Array<{ drawing: BatchDrawing; file: IndexedFile }>;
}

function slotScope(directory: string, drawing: BatchDrawing): string {
  return `${directory}|slot:${drawing.appearanceVersionId}:${drawing.mainCategoryId}:${drawing.projectItemId}`;
}

function issueAffectsScope(issue: UnconfirmedSlot, scope: string): boolean {
  const [appearance,category,project] = scope.slice(scope.lastIndexOf('|slot:')+6).split(':').map(Number);
  return (!issue.versions?.length || issue.versions.includes(appearance))
    && (issue.mainCategoryId == null || issue.mainCategoryId === category)
    && (issue.projectItemId == null || issue.projectItemId === project);
}

/** Called inside the PDF index transaction after traversal and fingerprint validation. */
export function reconcileDrawingLifecycleScan(
  db: PlannerDatabase, workspace: string, directoryPaths: readonly string[], scanId: number, time: string,
): void {
  const parsed = new Map<string, ReturnType<typeof parseMaterialBatch>>();
  const observedProducts = new Set<string>();
  for (const directory of directoryPaths) {
    const segments = directory.split(/[\\/]/);
    if (segments.length === 2 || (segments.length === 3 && isProductionChangeDirectory(segments[2]))) {
      observedProducts.add(toWorkspacePathKey(segments.slice(0, 2).join('/')));
    }
    if (segments.length !== 4) continue;
    const batch = parseMaterialBatch(directory + '/fixture.pdf');
    if (batch) parsed.set(toWorkspacePathKey(batch.relativePath), batch);
  }
  if (!parsed.size && !observedProducts.size) return;

  const byDirectory = new Map<string, Array<{id:number;canonical:number}>>();
  const directoriesByProduct = new Map<number, Set<string>>();
  const products = db.prepare('select id,product_category as productCategory,sku,model from products where deleted_at is null')
    .all() as Array<{ id:number; productCategory:string; sku:string|null; model:string }>;
  for (const p of products) {
    if (!p.sku || !p.productCategory) continue;
    const key = toWorkspacePathKey(buildProductDirectory({ ...p, sku: p.sku }));
    const canonical = resolveCanonicalProductId(db,p.id);
    const owners = byDirectory.get(key) ?? [];
    owners.push({id:p.id,canonical});
    byDirectory.set(key,owners);
    const known = directoriesByProduct.get(canonical) ?? new Set<string>();
    known.add(key);
    directoriesByProduct.set(canonical,known);
  }

  const fileGroups = new Map<string, IndexedFile[]>();
  const blocked = new Set<string>();
  const uncertain = new Map<string, UnconfirmedSlot[]>();
  const files = db.prepare(`select relative_path as path,content_sha256 as hash,match_status as match,
    conversion_type as conversion,management_state as management,drawing_id as planned,historical_drawing_id as historical
    from pdf_files where last_seen_scan_run_id=? and is_present=1 order by path_key`).all(scanId) as IndexedFile[];
  for (const file of files) {
    if (!isProductionChangeDirectory(file.path.split(/[\\/]/)[2] ?? '')) continue;
    const batch = parseMaterialBatch(file.path);
    if (!batch || !parsed.has(toWorkspacePathKey(batch.relativePath))) {
      blocked.add(toWorkspacePathKey(file.path.split(/[\\/]/).slice(0,2).join('/')));
      continue;
    }
    const key = toWorkspacePathKey(batch.relativePath);
    const rows = fileGroups.get(key) ?? [];
    rows.push(file);
    fileGroups.set(key,rows);
  }

  const batches = new Map<string, ObservedBatch[]>();
  const drawings = new DrawingRepository(db);
  const lifecycle = new DrawingLifecycleStore(db);
  const evidence = new Map<string, ReturnType<typeof resolveLifecycleAppearance>>();
  const records = new Map<number, ReturnType<DrawingRepository['get']>>();
  const pending = new Map<number, string>();
  function addIssue(directory: string, issue: UnconfirmedSlot, signedId?: number) {
    const issues = uncertain.get(directory) ?? [];
    issues.push(issue);
    uncertain.set(directory,issues);
    if (signedId !== undefined && (issue.reason || !pending.has(signedId))) pending.set(signedId,issue.reason);
  }
  const identity = db.prepare(`insert into drawing_lifecycle_batch_paths(workspace,path) values (?,?)
    on conflict(workspace,path) do update set path=excluded.path returning id`);
  for (const [path, batch] of parsed) {
    if (!batch) continue;
    const directory = toWorkspacePathKey(batch.productDirectory);
    const owners = byDirectory.get(directory) ?? [];
    const productId = owners[0]?.canonical;
    if (owners.length !== 1 || directoriesByProduct.get(productId)?.size !== 1
      || batch.recognitionStatus !== 'recognized') {
      blocked.add(directory);
      continue;
    }
    const sequence = batches.get(directory) ?? [];
    batches.set(directory,sequence);
    const members: ObservedBatch['members'] = [];
    const rows = fileGroups.get(path) ?? [];
    for (const row of rows) {
      if (row.management === 'ignored' || row.conversion === 'source') continue;
      const signedId = row.planned ?? (row.historical === null ? undefined : -row.historical);
      if (signedId !== undefined && !records.has(signedId)) records.set(signedId,drawings.get(signedId));
      const record = signedId === undefined ? undefined : records.get(signedId);
      if (!record || record.deletedAt || row.conversion !== 'outlined' || row.match !== 'matched' || !row.hash || row.management !== 'included') {
        addIssue(directory,{reason:'定稿 PDF 的图号身份或扫描证据待确认'},signedId);
        continue;
      }
      const evidenceKey = `${productId}:${record.id}`;
      const confirmed = evidence.get(evidenceKey) ?? resolveLifecycleAppearance(db,record,productId);
      evidence.set(evidenceKey,confirmed);
      const mainCategoryId = record.mainCategoryId;
      const projectItemId = record.projectItemId;
      if (mainCategoryId == null || projectItemId == null || confirmed.id === undefined) {
        const reason = mainCategoryId == null || projectItemId == null ? '图号的主类别或项目明细未匹配' : confirmed.reason!;
        addIssue(directory,{reason,mainCategoryId,projectItemId,versions:confirmed.versions},record.id);
        continue;
      }
      if (!pending.has(record.id)) pending.set(record.id,'');
      members.push({drawing:{origin:record.origin,id:Math.abs(record.id),productId,
        appearanceVersionId:confirmed.id,mainCategoryId,projectItemId,colorCode:record.colorCode},file:row});
    }
    const {id} = identity.get(workspace,path) as {id:number};
    sequence.push({id,name:batch.name, sequenceNumber:batch.sequenceNumber,businessDate:batch.businessDate,members,drawings:members.map(member => member.drawing),
      contentFingerprint:createHash('sha256').update(JSON.stringify(rows.map(({path,hash}) => [path,hash]))).digest('hex'),
      fingerprint:createHash('sha256').update(JSON.stringify([rows,members.map(member => member.drawing)])).digest('hex')});
  }
  for (const [directory, sequence] of batches) {
    const scopes = lifecycle.knownScopes(workspace,directory);
    const issues = uncertain.get(directory) ?? [];
    if (blocked.has(directory)) {
      for (const scope of scopes) lifecycle.flagScope(workspace,scope,'批次目录或产品归属待确认',time);
      continue;
    }
    const appearances = new Set(sequence.flatMap(batch => batch.drawings.map(drawing => drawing.appearanceVersionId)));
    if (appearances.size > 1 && scopes.length) {
      // The directory order alone does not prove that a later batch supersedes a different appearance.
      const reason = '同一资料目录包含多个已确认外观，批次间适用范围待确认';
      for (const scope of scopes) lifecycle.flagScope(workspace,scope,reason,time);
      for (const batch of sequence) for (const {drawing} of batch.members) {
        const id = drawing.origin==='planned' ? drawing.id : -drawing.id;
        if (!pending.get(id)) pending.set(id,reason);
      }
      continue;
    }
    if (scopes.includes(directory) || (!scopes.length && !issues.length && appearances.size <= 1)) {
      lifecycle.observe(workspace,directory,sequence,time,{complete:!issues.length});
      continue;
    }

    // Uncertainty in an unrelated slot must not prevent a safe baseline. Keep the
    // same scope on later scans, including empty batches that prove absence.
    const relevant = new Set(scopes);
    for (const batch of sequence) for (const drawing of batch.drawings) relevant.add(slotScope(directory,drawing));
    for (const scope of relevant) {
      const issue = issues.find(candidate => issueAffectsScope(candidate,scope));
      if (issue) {
        lifecycle.flagScope(workspace,scope,issue.reason,time);
        for (const batch of sequence) for (const {drawing} of batch.members) {
          if (slotScope(directory,drawing)===scope) pending.set(drawing.origin==='planned'?drawing.id:-drawing.id,issue.reason);
        }
        continue;
      }
      const slotBatches = sequence.map(batch => {
        const members = batch.members.filter(({drawing}) => slotScope(directory,drawing)===scope);
        return {...batch,drawings:members.map(member => member.drawing),
          fingerprint:createHash('sha256').update(JSON.stringify(members)).digest('hex')};
      });
      const relevantBatches = appearances.size > 1 ? slotBatches.filter(batch => batch.drawings.length) : slotBatches;
      lifecycle.observe(workspace,scope,relevantBatches,time);
    }
  }
  for (const directory of observedProducts) {
    if (!batches.has(directory) && !blocked.has(directory)) {
      for (const scope of lifecycle.knownScopes(workspace,directory)) {
        lifecycle.flagScope(workspace,scope,'已处理批次的文件清单发生变化',time);
      }
    }
  }
  for (const directory of blocked) {
    if (!batches.has(directory)) for (const scope of lifecycle.knownScopes(workspace,directory)) {
      lifecycle.flagScope(workspace,scope,'批次目录或产品归属待确认',time);
    }
  }
  for (const [id,reason] of pending) lifecycle.recordPending(workspace,id>0?'planned':'historical',Math.abs(id),reason,time);
}
