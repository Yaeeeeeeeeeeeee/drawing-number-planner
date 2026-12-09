import { createHash } from 'node:crypto';
import type { PlannerDatabase } from '../../db/database.js';
import { businessBatchRank } from '../files/batch-business-order.js';
import { findBatchProduct } from '../files/material-batch-repository.js';
import { parseMaterialBatchDirectory } from '../files/material-batch-parser.js';
import { buildProductDirectory, isProductionChangeDirectory } from '../files/directory-policy.js';
import { MaterialBatchService } from '../files/material-batch-service.js';
import { toWorkspacePathKey } from '../files/workspace-paths.js';
import { resolveCanonicalProductId } from '../products/appearance-identity.js';
import { DrawingRepository } from './drawing-repository.js';
import { DrawingLifecycleStore, type VerifiedDrawingBatch } from './drawing-lifecycle-store.js';
import { inferColorZeroUsage, parseLifecycleDrawingCode, resolveBatchColorRange } from './drawing-lifecycle-v3-core.js';
import { describeDrawingEvidence, readV3DrawingEvidence } from './drawing-lifecycle-v3-evidence.js';
import type { BatchDrawing } from './drawing-lifecycle-comparison.js';

interface IndexedFile {
  path: string;
  batchPath: string | null;
  hash: string | null;
  match: string;
  conversion: string;
  management: string;
  planned: number | null;
  historical: number | null;
}

type ParsedBatch = NonNullable<ReturnType<typeof parseMaterialBatchDirectory>>;
interface Member { prefix: string; drawing: BatchDrawing; path: string; hash: string }
type Observation = Omit<VerifiedDrawingBatch, 'drawings'> & {
  members: Member[];
  qualified: boolean;
  hasUnresolvedFile: boolean;
  range: ReturnType<typeof resolveBatchColorRange>;
  closedEmpty: boolean;
};

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scopeName = (directory: string, prefix: string) => directory+'|v3:'+prefix;
const directoryOf = (path: string) => toWorkspacePathKey(path.split(/[\\/]/).slice(0,2).join('/'));
const is03 = (path: string) => isProductionChangeDirectory(path.split(/[\\/]/)[2] ?? '');
const groupOf = (prefix: string) => prefix.slice(0,10)+prefix.slice(11); // All identity segments with the color digit omitted.

function acceptsColor(range: Observation['range'], color: string, present: boolean, shared: boolean): boolean {
  if (range.kind === 'uncertain') return false;
  if (range.kind === 'all') return ['0','1','2'].includes(color);
  if (color==='1') return range.colors.includes('black');
  if (color==='2') return range.colors.includes('gray');
  return color==='0' && (range.colors.includes('white') || present || shared);
}

/** Runs only in the index transaction after verified traversal and file fingerprinting. */
export function reconcileDrawingLifecycleScan(
  db: PlannerDatabase, workspace: string, directoryPaths: readonly string[], scanId: number, time: string,
  emptyDirectories?: ReadonlyMap<string,string>, confirmedEmptyToken?: string, traversedPdfPaths?: ReadonlySet<string>,
) {
  const diagnostics = {scanId,workspace,emptyCandidates:[] as Array<{id:number;path:string;token:string}>,
    discovered:0,recognized:0,productResolved:0,registered:0,outlined:0,appearanceConfirmed:0,appearancePending:0,
    newSnapshots:0,newBaselines:0,newEvents:0,reasons:{} as Record<string,number>};
  const note = (reason:string) => { diagnostics.reasons[reason]=(diagnostics.reasons[reason]??0)+1; };
  if (!traversedPdfPaths) {
    note('缺少本次逐目录遍历和索引覆盖证据');
    return diagnostics;
  }
  const totals = () => db.prepare(`select
    (select count(*) from drawing_lifecycle_batches where workspace=?) snapshots,
    count(*) events,count(case when kind='baseline' then 1 end) baselines
    from drawing_lifecycle_events where workspace=?`).get(workspace,workspace) as {snapshots:number;events:number;baselines:number};
  const before = totals();
  const lifecycle = new DrawingLifecycleStore(db,note);
  const drawingRepo = new DrawingRepository(db);
  const batchService = new MaterialBatchService(db);
  const owners = new Map<string,Array<{id:number}>>();
  const products = db.prepare('select id,sku,model,product_category as productCategory from products where deleted_at is null')
    .all() as Array<{id:number;sku:string|null;model:string;productCategory:string}>;
  for (const product of products) {
    if (!product.sku) continue;
    const directory = toWorkspacePathKey(buildProductDirectory({...product,sku:product.sku}));
    const matches = owners.get(directory) ?? [];
    matches.push(product);
    owners.set(directory,matches);
  }
  const batches = new Map<string, ParsedBatch>();
  for (const path of directoryPaths) {
    const parsed = parseMaterialBatchDirectory(path);
    if (parsed) batches.set(toWorkspacePathKey(parsed.relativePath),parsed);
  }
  diagnostics.discovered = batches.size;
  const invalidDirectories = new Set<string>();
  const invalidBatches = new Set<string>();
  const indexed = new Map<string, IndexedFile[]>();
  const readRows = db.prepare(`select relative_path as path,content_sha256 as hash,match_status as match,
    conversion_type as conversion,management_state as management,drawing_id as planned,historical_drawing_id as historical,
    (select relative_path from material_batches where id=pdf_files.material_batch_id) as batchPath
    from pdf_files where last_seen_scan_run_id=? and is_present=1 order by path_key`).all(scanId) as IndexedFile[];
  const pathsSeen = new Set<string>();
  const findBatch = (path:string) => {
    const parts = path.split('\\');
    return parts.length>4 ? parts.slice(0,4).join('\\') : null;
  };
  for (const row of readRows) {
    const path = toWorkspacePathKey(row.path);
    if (!is03(path)) continue;
    pathsSeen.add(path);
    const key = findBatch(path);
    if (!key || !batches.has(key)) {
      invalidDirectories.add(directoryOf(path));
      note('03 定稿无法归入已遍历的业务批次');
      continue;
    }
    if (!traversedPdfPaths.has(path)) {
      invalidBatches.add(key);
      note('索引中的 PDF 缺少独立的目录枚举证据');
      continue;
    }
    if (row.management !== 'ignored' && row.conversion !== 'source'
      && (!row.batchPath || toWorkspacePathKey(row.batchPath) !== key)) {
      invalidBatches.add(key);
      note('定稿 PDF 的批次索引与实际目录不一致');
      continue;
    }
    const rows = indexed.get(key)??[];
    rows.push(row);
    indexed.set(key,rows);
  }
  for (const path of traversedPdfPaths) if (is03(path) && !pathsSeen.has(path)) {
    const key = findBatch(path);
    if (key && batches.has(key)) invalidBatches.add(key);
    else invalidDirectories.add(directoryOf(path));
    note('目录中枚举的 PDF 未进入本次索引');
  }
  const insertPath = db.prepare(`insert into drawing_lifecycle_batch_paths(workspace,path) values (?,?)
    on conflict(workspace,path) do update set path=excluded.path returning id`);
  const pending = new Map<number,string>();
  const observations = new Map<string, Observation[]>();
  const recordEvidence = new Map<number, ReturnType<typeof readV3DrawingEvidence>>();
  const isProjectKnown = db.prepare(`select 1 from dictionary_items item join dictionary_items main on main.id=item.parent_id
    where item.type='project_item' and main.type='main_category' and main.code=? and item.code=?`);
  for (const [path,batch] of batches) {
    const directory = directoryOf(path);
    if (batch.recognitionStatus!=='recognized') {
      invalidDirectories.add(directory);
      note('批次名称无法识别');
      continue;
    }
    diagnostics.recognized++;
    const owner = findBatchProduct(db,batch.directoryContext);
    const exactOwners = owners.get(directory) ?? [];
    const mapped = exactOwners[0];
    if (!mapped || owner.exited || exactOwners.length!==1 || (owner.productId!==null && mapped.id!==owner.productId)) {
      invalidDirectories.add(directory);
      note('产品目录归属缺失或不唯一');
      continue;
    }
    const knownProduct = resolveCanonicalProductId(db,mapped.id);
    diagnostics.productResolved++;
    const {id} = insertPath.get(workspace,path) as {id:number};
    diagnostics.registered++;
    const rows = indexed.get(path)??[];
    if (!invalidDirectories.has(directory) && !invalidBatches.has(path)) {
      const scanned = rows.length; // The earlier bidirectional path comparison verified every row in this batch.
      const fingerprint = digest(rows.map(row=>[row.path,row.hash,row.match,row.conversion,row.management,row.planned,row.historical]));
      db.prepare(`insert into drawing_lifecycle_traversal
        (workspace,batch_id,scan_run_id,fingerprint,scanned_pdfs,indexed_pdfs,recorded_at)
        select ?,?,?,?,?,?,? where not exists (select 1 from drawing_lifecycle_traversal
          where workspace=? and batch_id=? and fingerprint=?)`)
        .run(workspace,id,scanId,fingerprint,scanned,rows.length,time,workspace,id,fingerprint);
    }
    const range = resolveBatchColorRange(batch.name);
    let qualified = range.kind!=='uncertain' && !invalidBatches.has(path);
    let hasUnresolvedFile = invalidBatches.has(path);
    let closedEmpty = false;
    let emptyConfirmation: string|undefined;
    const members:Member[]=[];
    for (const row of rows) {
      if (row.management==='ignored' || row.conversion==='source') continue;
      const sid = row.planned ?? (row.historical!==null ? -row.historical : null);
      const record = sid===null ? null : drawingRepo.get(sid);
      if (!record || record.deletedAt || !row.hash || row.match!=='matched' || row.conversion!=='outlined' || row.management!=='included') {
        qualified=false;
        hasUnresolvedFile=true;
        if (sid!==null) pending.set(sid,'定稿 PDF 的图号身份或扫描证据待确认');
        note('定稿 PDF 的图号身份或扫描证据待确认');
        continue;
      }
      diagnostics.outlined++;
      const evidence = recordEvidence.get(record.id) ?? readV3DrawingEvidence(db,record,batchService,
        batchService.getDrawingBatchFacts(record.origin,Math.abs(record.id),record.productId));
      recordEvidence.set(record.id,evidence);
      const code = evidence.code;
      // A matched file can still have an invalid embedded project code.
      if (!code || !isProjectKnown.get(code.mainCategoryCode,code.projectItemCode)) {
        qualified=false;
        hasUnresolvedFile=true;
        pending.set(record.id,'图号的主类别或项目明细未匹配');
        note('图号的主类别或项目明细未匹配');
        continue;
      }
      if (evidence.judgment!=='determined' || evidence.productId!==knownProduct
        || !acceptsColor(range,code.colorCode,true,false)) {
        diagnostics.appearancePending++;
        pending.set(record.id,describeDrawingEvidence(evidence)
          ?? (evidence.productId!==knownProduct ? '图号关联产品与此次扫描的产品目录不一致' : '图号颜色不在该批次适用范围'));
        // Scope may retain positive evidence for unrelated prefixes, but this prefix remains blocked.
        members.push({prefix:code.prefix,drawing:{id:Math.abs(record.id),origin:record.origin,
          productId:-1,appearanceVersionId:Number(code.appearanceCode),mainCategoryId:Number(code.mainCategoryCode),
          projectItemId:Number(code.projectItemCode),colorCode:code.colorCode},path:row.path,hash:row.hash});
        continue;
      }
      diagnostics.appearanceConfirmed++;
      if (!pending.has(record.id)) pending.set(record.id,'');
      members.push({prefix:code.prefix,drawing:{id:Math.abs(record.id),origin:record.origin,productId:knownProduct,
        appearanceVersionId:Number(code.appearanceCode),mainCategoryId:Number(code.mainCategoryCode),
        projectItemId:Number(code.projectItemCode),colorCode:code.colorCode},path:row.path,hash:row.hash});
    }
    const closureScope = 'empty-closure:'+id;
    const latestApproval = db.prepare(`select reason from drawing_lifecycle_scope_events
      where workspace=? and scope=? order by id desc limit 1`).pluck().get(workspace,closureScope) as string|undefined;
    const observed = emptyDirectories?.get(path);
    const token = !rows.length && observed ? digest([workspace,id,path,observed]) : undefined;
    const setApproval = (decision:string) => db.prepare(`insert into drawing_lifecycle_scope_events(workspace,scope,reason,recorded_at)
      values(?,?,?,?)`).run(workspace,closureScope,decision,time);
    if (!invalidDirectories.has(directory) && !invalidBatches.has(path) && latestApproval && latestApproval!=='revoked' && latestApproval!==token) {
      setApproval('revoked');
    }
    if (!rows.length) {
      if (token && !invalidDirectories.has(directory) && !invalidBatches.has(path) && (token===latestApproval || token===confirmedEmptyToken)) {
        if (latestApproval!==token) setApproval(token);
        emptyConfirmation=token;
        closedEmpty=true;
      } else {
        if (token && !invalidDirectories.has(directory) && !invalidBatches.has(path)) diagnostics.emptyCandidates.push({id,path:batch.relativePath,token});
        note('空批次待人工确认结案');
      }
      qualified &&= closedEmpty;
    } else if (!members.length) qualified=false;

    const observationsForProduct = observations.get(directory)??[];
    observationsForProduct.push({id,name:batch.name,sequenceNumber:batch.sequenceNumber,businessDate:batch.businessDate,
      qualified,hasUnresolvedFile,closedEmpty,emptyConfirmation,range,members,fingerprint:digest(rows.map(row=>[row.path,row.hash,row.management]))});
    observations.set(directory,observationsForProduct);
  }
  for (const [directory, sequence] of observations) {
    const order = businessBatchRank(sequence);
    const scopes = lifecycle.knownScopes(workspace,directory).filter(scope=>scope.startsWith(directory+'|v3:'));
    if (!order || new Set(sequence.map(order)).size!==sequence.length || invalidDirectories.has(directory)) {
      for (const scope of scopes) lifecycle.flagScope(workspace,scope,'批次目录遍历、产品归属或业务顺序待确认',time);
      note('批次目录遍历、产品归属或业务顺序待确认');
      continue;
    }
    const appearances = new Set(sequence.flatMap(b=>b.members.map(m=>m.drawing.appearanceVersionId)));
    const newest = [...sequence].sort((a,b)=>order(b)-order(a))[0];
    const prefixes = new Set([...scopes.map(s=>s.slice((directory+'|v3:').length)),...sequence.flatMap(b=>b.members.map(m=>m.prefix))]);
    for (const prefix of prefixes) {
      const scope = scopeName(directory,prefix);
      const color = prefix.split('.')[2][2];
      const related = sequence.map(batch=>({batch,members:batch.members.filter(m=>m.prefix===prefix)}));
      if (related.some(({members})=>members.some(m=>m.drawing.productId<0))) {
        lifecycle.flagScope(workspace,scope,'产品、外观或颜色的证据待确认',time);
        continue;
      }
      const shared = color==='0' && inferColorZeroUsage(related.map(({batch,members})=>({
        batchId:String(batch.id),range:batch.range,present:batch.qualified && members.length>0,
      }))).usage==='shared';
      const qualified:VerifiedDrawingBatch[] = [];
      for (const {batch,members} of related) {
        if (!batch.qualified || !acceptsColor(batch.range,color,members.length>0,shared)) continue;
        if (!members.length) {
          const appearance = Number(prefix.split('.')[2].slice(0,2));
          const sameSlotOtherColor = batch.members.some(other=>other.prefix!==prefix && groupOf(other.prefix)===groupOf(prefix));
          if (sameSlotOtherColor || batch.members.some(m=>m.drawing.productId<0)
            || !(batch.closedEmpty ? appearances.size===1 && appearances.has(appearance)
              : batch.members.some(m=>m.drawing.appearanceVersionId===appearance))) continue;
        }
        qualified.push({...batch,drawings:members.map(m=>m.drawing),
          fingerprint:digest([batch.range,batch.emptyConfirmation,members.map(m=>[m.path,m.hash,m.drawing.id,m.drawing.origin])])});
      }
      if (newest.hasUnresolvedFile && scopes.includes(scope) && acceptsColor(newest.range,color,false,shared)) {
        lifecycle.flagScope(workspace,scope,'最新批次存在无法确认的定稿文件',time);
        continue;
      }
      if (qualified.length) lifecycle.observe(workspace,scope,qualified,time,{complete:true,strict:true});
    }
  }
  for (const directoryPath of directoryPaths) {
    if (directoryPath.split(/[\\/]/).length!==2) continue;
    const directory=directoryOf(directoryPath);
    if (!observations.has(directory)) for (const scope of lifecycle.knownScopes(workspace,directory)) {
      lifecycle.flagScope(workspace,scope,'已处理批次的文件清单发生变化',time);
    }
  }
  for (const [id,reason] of pending) lifecycle.recordPending(workspace,id>0?'planned':'historical',Math.abs(id),reason,time);
  const after = totals();
  diagnostics.newSnapshots=after.snapshots-before.snapshots;
  diagnostics.newEvents=after.events-before.events;
  diagnostics.newBaselines=after.baselines-before.baselines;
  return diagnostics;
}
