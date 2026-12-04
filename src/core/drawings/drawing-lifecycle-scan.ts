import { createHash } from 'node:crypto';
import type { PlannerDatabase } from '../../db/database.js';
import { findBatchProduct } from '../files/material-batch-repository.js';
import { parseMaterialBatchDirectory } from '../files/material-batch-parser.js';
import { buildProductDirectory, isProductionChangeDirectory } from '../files/directory-policy.js';
import { toWorkspacePathKey } from '../files/workspace-paths.js';
import { resolveCanonicalProductId } from '../products/appearance-identity.js';
import { resolveLifecycleAppearance } from './drawing-lifecycle-evidence.js';
import { DrawingRepository } from './drawing-repository.js';
import { DrawingLifecycleStore, type VerifiedDrawingBatch } from './drawing-lifecycle-store.js';
import type { BatchDrawing } from './drawing-lifecycle-comparison.js';

interface IndexedFile {
  path: string;
  batchPath?: string | null;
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
  db: PlannerDatabase, workspace: string, directoryPaths: readonly string[], scanId: number, time: string, emptyDirectories?: ReadonlyMap<string,string>, confirmedEmptyToken?: string,
) {
  const diagnostics = {scanId, workspace, emptyCandidates: [] as Array<{id:number;path:string;token:string}>, discovered:0, recognized:0, productResolved:0, registered:0, outlined:0,
    appearanceConfirmed:0, appearancePending:0, newSnapshots:0, newBaselines:0, newEvents:0,
    reasons: {} as Record<string,number>};
  const note = (reason:string) => { diagnostics.reasons[reason] = (diagnostics.reasons[reason] ?? 0) + 1; };
  const totals = () => db.prepare(`select
    (select count(*) from drawing_lifecycle_batches where workspace=?) snapshots,
    count(*) events, count(case when kind='baseline' then 1 end) baselines
    from drawing_lifecycle_events where workspace=?`).get(workspace,workspace) as {snapshots:number;events:number;baselines:number};
  const before = totals();
  const parsed = new Map<string, ReturnType<typeof parseMaterialBatchDirectory>>();
  const observedProducts = new Set<string>();
  for (const directory of directoryPaths) {
    const segments = directory.split(/[\\/]/);
    if (segments.length === 2 || (segments.length === 3 && isProductionChangeDirectory(segments[2]))) {
      observedProducts.add(toWorkspacePathKey(segments.slice(0, 2).join('/')));
    }
    const batch = parseMaterialBatchDirectory(directory);
    if (batch) parsed.set(toWorkspacePathKey(batch.relativePath), batch);
  }
  diagnostics.discovered = parsed.size;
  if (!parsed.size) note('未观察到 03 批次目录');
  if (!parsed.size && !observedProducts.size) return diagnostics;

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
  const closureIssues = new Map<string,string>();
  const uncertain = new Map<string, UnconfirmedSlot[]>();
  const files = db.prepare(`select (select relative_path from material_batches where id=pdf_files.material_batch_id) as batchPath,relative_path as path,content_sha256 as hash,match_status as match,
    conversion_type as conversion,management_state as management,drawing_id as planned,historical_drawing_id as historical
    from pdf_files where last_seen_scan_run_id=? and is_present=1 order by path_key`).all(scanId) as IndexedFile[];
  for (const file of files) {
    if (!isProductionChangeDirectory(file.path.split(/[\\/]/)[2] ?? '')) continue;
    const key = file.batchPath && toWorkspacePathKey(file.batchPath);
    if (!key || !parsed.has(key)) {
      blocked.add(toWorkspacePathKey(file.path.split(/[\\/]/).slice(0,2).join('/')));
      continue;
    }
    const rows = fileGroups.get(key) ?? [];
    // Keep the stored fingerprint shape compatible with existing Schema 28 snapshots.
    const {batchPath, ...indexedFile} = file;
    rows.push(indexedFile);
    fileGroups.set(key,rows);
  }

  const batches = new Map<string, ObservedBatch[]>();
  const drawings = new DrawingRepository(db);
  const lifecycle = new DrawingLifecycleStore(db,note);
  const evidence = new Map<string, ReturnType<typeof resolveLifecycleAppearance>>();
  const records = new Map<number, ReturnType<DrawingRepository['get']>>();
  const pending = new Map<number, string>();
  function addIssue(directory: string, issue: UnconfirmedSlot, signedId?: number) {
    note(issue.reason);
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
    if (batch.recognitionStatus === 'recognized') diagnostics.recognized++;
    else note('批次名称无法识别');
    const attribution = findBatchProduct(db,batch.directoryContext);
    const ownerConfirmed = owners.length === 1 && directoriesByProduct.get(productId)?.size === 1
      && !attribution.exited && (attribution.productId === null || attribution.productId === owners[0].id);
    if (ownerConfirmed) diagnostics.productResolved++;
    else note('产品目录归属缺失或不唯一');
    if (!ownerConfirmed || batch.recognitionStatus !== 'recognized') {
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
      diagnostics.outlined++;
      const evidenceKey = `${productId}:${record.id}`;
      const confirmed = evidence.get(evidenceKey) ?? resolveLifecycleAppearance(db,record,productId);
      evidence.set(evidenceKey,confirmed);
      if (confirmed.id === undefined) diagnostics.appearancePending++;
      else diagnostics.appearanceConfirmed++;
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
    diagnostics.registered++;
    if (!rows.length) {
      const observation = emptyDirectories?.get(path);
      const token = observation && createHash('sha256').update(JSON.stringify([workspace,id,path,observation])).digest('hex');
      const scope = 'empty-closure:' + id;
      const approved = token && db.prepare('select 1 from drawing_lifecycle_scope_events where workspace=? and scope=? and reason=?').get(workspace,scope,token);
      if (!approved && token && token === confirmedEmptyToken) {
        db.prepare('insert into drawing_lifecycle_scope_events(workspace,scope,reason,recorded_at) values (?,?,?,?)').run(workspace,scope,token,time);
      } else if (!approved) {
        if (token) diagnostics.emptyCandidates.push({id,path:batch.relativePath,token});
        const reason = token ? '空批次待人工确认结案' : '批次没有定稿 PDF 且目录未证实为空';
        closureIssues.set(directory,reason);
        note(reason);
        blocked.add(directory);
        continue;
      }
    } else if (!members.length && !uncertain.get(directory)?.length) {
      note('批次未包含有效定稿，无法判定取消使用');
      blocked.add(directory);
      continue;
    }
    sequence.push({id,name:batch.name, sequenceNumber:batch.sequenceNumber,businessDate:batch.businessDate,members,drawings:members.map(member => member.drawing),
      contentFingerprint:createHash('sha256').update(JSON.stringify(rows.map(({path,hash}) => [path,hash]))).digest('hex'),
      fingerprint:createHash('sha256').update(JSON.stringify([rows,members.map(member => member.drawing)])).digest('hex')});
  }
  for (const [directory, sequence] of batches) {
    const scopes = lifecycle.knownScopes(workspace,directory);
    const issues = uncertain.get(directory) ?? [];
    if (blocked.has(directory)) {
      for (const scope of scopes) lifecycle.flagScope(workspace,scope,closureIssues.get(directory) ?? '批次目录或产品归属待确认',time);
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
      lifecycle.flagScope(workspace,scope,closureIssues.get(directory) ?? '批次目录或产品归属待确认',time);
    }
  }
  for (const [id,reason] of pending) lifecycle.recordPending(workspace,id>0?'planned':'historical',Math.abs(id),reason,time);
  const after = totals();
  diagnostics.newSnapshots = after.snapshots - before.snapshots;
  diagnostics.newEvents = after.events - before.events;
  diagnostics.newBaselines = after.baselines - before.baselines;
  return diagnostics;
}
