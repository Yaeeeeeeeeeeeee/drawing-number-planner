import { createHash } from 'node:crypto';
import type { PlannerDatabase } from '../../db/database.js';
import { parseMaterialBatch } from '../files/material-batch-parser.js';
import { buildProductDirectory, isProductionChangeDirectory } from '../files/directory-policy.js';
import { toWorkspacePathKey } from '../files/workspace-paths.js';
import { resolveCanonicalProductId } from '../products/appearance-identity.js';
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
  const uncertain = new Set<string>();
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

  const batches = new Map<string, VerifiedDrawingBatch[]>();
  const drawings = new DrawingRepository(db);
  const lifecycle = new DrawingLifecycleStore(db);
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
    const members: BatchDrawing[] = [];
    const rows = fileGroups.get(path) ?? [];
    for (const row of rows) {
      if (row.management === 'ignored' || row.conversion === 'source') continue;
      const record = row.conversion === 'outlined' && row.match === 'matched' && row.hash && row.management === 'included'
        && (row.planned !== null) !== (row.historical !== null)
        ? drawings.get(row.planned ?? -row.historical!) : undefined;
      if (!record || record.deletedAt || record.productId !== productId
        || record.appearanceVersionId == null || record.mainCategoryId == null || record.projectItemId == null) {
        uncertain.add(directory);
        continue;
      }
      members.push({origin:record.origin,id:Math.abs(record.id),productId,
        appearanceVersionId:record.appearanceVersionId,mainCategoryId:record.mainCategoryId,
        projectItemId:record.projectItemId,colorCode:record.colorCode});
    }
    const {id} = identity.get(workspace,path) as {id:number};
    sequence.push({id,name:batch.name, sequenceNumber:batch.sequenceNumber,businessDate:batch.businessDate,drawings:members,
      contentFingerprint:createHash('sha256').update(JSON.stringify(rows.map(({path,hash}) => [path,hash]))).digest('hex'),
      fingerprint:createHash('sha256').update(JSON.stringify([rows,members])).digest('hex')});
  }
  for (const [directory, sequence] of batches) {
    if (blocked.has(directory)) {
      lifecycle.flagScope(workspace,directory,'批次识别或图号、产品及外观归属待确认',time);
    } else {
      lifecycle.observe(workspace,directory,sequence,time, { complete: !uncertain.has(directory) });
    }
  }
  for (const directory of observedProducts) {
    if (!batches.has(directory) && !blocked.has(directory)) lifecycle.flagScope(workspace,directory,'已处理批次的文件清单发生变化',time);
  }
  for (const directory of blocked) {
    if (!batches.has(directory)) lifecycle.flagScope(workspace,directory,'批次识别或图号、产品及外观归属待确认',time);
  }
}
