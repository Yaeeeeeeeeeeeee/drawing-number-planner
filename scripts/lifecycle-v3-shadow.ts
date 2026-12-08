import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { DrawingQueryService } from '../src/core/drawings/drawing-query-service.js';
import {
  compareOrderedLifecycleBatches, inferColorZeroUsage, parseLifecycleDrawingCode, resolveBatchColorRange,
  type LifecycleGroupEvidence, type OrderedBatchInput,
} from '../src/core/drawings/drawing-lifecycle-v3-core.js';
import { businessBatchRank } from '../src/core/files/batch-business-order.js';

const expectedDatabaseSha = 'b6d3ec4b32afab3198d3b944c696732f99e304b81e42c3b572f9b780827bdd47';
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function sorted<T>(items: Iterable<T>, key: (item: T) => string) {
  return [...items].sort((left, right) => compareText(key(left), key(right)));
}

interface Batch {
  id: number; directory: string; productId: number | null; name: string;
  sequenceNumber: number | null; businessDate: string | null; recognition: string;
  present: number; scanRunId: number | null; warning: string | null;
}
interface DrawingIdentity { id: number; code: string; status: string; deletedAt: string | null }
type Detail = ReturnType<DrawingQueryService['get']>;
type Fact = NonNullable<Detail['batchFacts']>[number];
type Comparison = ReturnType<typeof compareOrderedLifecycleBatches>['comparisons'][number];

function exclusion(directory: string, code: string) {
  if (directory.toUpperCase().endsWith('-ZU100')) return 'zu100-old-sample';
  if (parseLifecycleDrawingCode(code)?.prefix.endsWith('.0227')) return 'confirmed-original-0227-error';
  return null;
}

function collect(db: Database.Database, perturb: boolean) {
  const one = (sql: string) => db.prepare(sql).pluck().get() as number;
  const all = <T>(sql: string) => {
    const rows = db.prepare(sql).all() as T[];
    return perturb ? rows.reverse() : rows;
  };
  const schema = one('select max(version) from schema_migrations');
  if (schema !== 28 || one('select count(*) from pdf_files') !== 2630
    || one('select count(*) from material_batches') !== 153) throw new Error('Unexpected pinned audit schema or counts');
  const trackedTables = ['products','drawing_numbers','historical_drawing_numbers','pdf_files','material_batches',
    'product_appearance_versions','drawing_association_audit','drawing_lifecycle_batch_paths','drawing_lifecycle_batches',
    'drawing_lifecycle_heads','drawing_lifecycle_events','drawing_lifecycle_status_events','drawing_lifecycle_scope_events'];
  const counts = Object.fromEntries(trackedTables.map(table => [table, one('select count(*) from '+table)]));
  const batches = all<Batch>(`select id, product_directory as directory,product_id as productId,name,
    sequence_number as sequenceNumber,business_date as businessDate,recognition_status as recognition,is_present as present,
    last_seen_scan_run_id as scanRunId,classification_warning as warning from material_batches`);
  const pdfCounts = all<{batchId:number|null;conversion:string;state:string;matchStatus:string;present:number;count:number}>(
    `select material_batch_id as batchId,conversion_type as conversion,management_state as state,match_status as matchStatus,
    is_present as present,count(*) as count from pdf_files group by 1,2,3,4,5`);
  const scanRuns = db.prepare(`select id,started_at,completed_at,total_current,missing_count,scope_kind
    from file_scan_runs order by id`).all();
  const identities = all<DrawingIdentity>(`select id,full_code as code,status,deleted_at as deletedAt from drawing_numbers
    union all select -id,full_code,status,deleted_at from historical_drawing_numbers`);
  const service = new DrawingQueryService(db);
  const factsByBatch = new Map<number, Array<{drawing: DrawingIdentity; fact: Fact; evidence: Detail['v3Evidence']; excluded: string|null}>>();
  const drawings = sorted(identities, item => item.code + '/' + item.id).map(drawing => {
    if (drawing.deletedAt) return { ...drawing,businessVersionStatus:null, evidence:null, facts:[] };
    const detail = service.get(drawing.id);
    const facts = [...(detail.batchFacts ?? [])].sort((a,b) => a.id-b.id);
    for (const fact of facts) {
      const observed = factsByBatch.get(fact.id) ?? [];
      observed.push({ drawing,fact,evidence:detail.v3Evidence,excluded:exclusion(fact.productDirectory,drawing.code) });
      factsByBatch.set(fact.id,observed);
    }
    return { ...drawing,businessVersionStatus:detail.versionStatus,evidence:detail.v3Evidence,
      facts:facts.map(fact=>({...fact,exclusion:exclusion(fact.productDirectory,drawing.code)})) };
  });
  const rowsByDirectory = new Map<string,Batch[]>();
  for (const batch of batches) {
    const existing = rowsByDirectory.get(batch.directory) ?? [];
    existing.push(batch);
    rowsByDirectory.set(batch.directory,existing);
  }
  const integrity = [...batches].sort((a,b)=>a.id-b.id).map(batch=>{
    const rows = factsByBatch.get(batch.id) ?? [];
    const indexed = pdfCounts.filter(row=>row.batchId===batch.id);
    const outlined = indexed.filter(row=>row.conversion==='outlined').reduce((sum,row)=>sum+row.count,0);
    const evidenceFiles = rows.reduce((sum,row)=>sum+row.fact.files.length,0);
    return {...batch,outlined,evidenceFiles,unresolvedFiles:outlineGap(outlined,evidenceFiles),
      indexedUniqueCodes:new Set(rows.map(row=>row.drawing.code)).size,eligibleCodes:new Set(rows.filter(row=>!row.excluded).map(row=>row.drawing.code)).size,
      verifiedDirectoryTraversal:false, colorRange:resolveBatchColorRange(batch.name)};
  });
  const coverage = new Map(integrity.map(row=>[row.id,row]));
  const scopes = sorted(rowsByDirectory.entries(),([directory])=>directory).map(([directory, records])=>{
    const recognized = records.filter(batch=>batch.recognition==='recognized' && batch.present===1);
    const rank = businessBatchRank(recognized);
    const orderUncertain = recognized.length>1 && (!rank || new Set(recognized.map(rank)).size!==recognized.length);
    const ordered = [...recognized].sort((a,b)=>(rank ? rank(a)-rank(b) : 0)||a.id-b.id);
    const groups = new Map<string, Array<{batchId:string; code:string; appearance:LifecycleGroupEvidence['appearance']; range: ReturnType<typeof resolveBatchColorRange>}>>();
    const inputs: OrderedBatchInput[] = ordered.map(batch=>{
      const entry = coverage.get(batch.id)!;
      const rows = (factsByBatch.get(batch.id)??[]).filter(row=>!row.excluded);
      for (const row of rows) {
        const parsed = parseLifecycleDrawingCode(row.drawing.code);
        if (!parsed) continue;
        const appearances = groups.get(parsed.prefix)??[];
        const matchingDirectory = row.evidence?.directoryEvidence.find(fact=>fact.batchId===batch.id);
        const productVerified = matchingDirectory?.directoryProductId!=null && matchingDirectory.directoryProductId===row.evidence?.productId;
        const appearance = row.fact.productConflict || row.evidence?.judgment==='confirmation-required' ? 'confirmation-required'
          : productVerified && row.evidence?.judgment==='determined' ? 'determined' : 'undetermined';
        appearances.push({batchId:String(batch.id),code:row.drawing.code,appearance,range:entry.colorRange});
        groups.set(parsed.prefix,appearances);
      }
      return {batchId:String(batch.id),batchName:batch.name,codes:sorted(new Set(rows.map(row=>row.drawing.code)),code=>code),
        integrity:{traversal:'unknown',materialMode:'complete-set',unresolvedFiles:entry.unresolvedFiles,present:batch.present===1}};
    });
    const matrix = sorted(groups.entries(),([prefix])=>prefix).map(([prefix, facts])=>{
      const appearance = facts.some(f=>f.appearance==='confirmation-required') ? 'confirmation-required'
        : facts.every(f=>f.appearance==='determined') ? 'determined' : 'undetermined';
      const colorZero = parseLifecycleDrawingCode(facts[0].code)?.colorCode==='0'
        ? inferColorZeroUsage(facts.map(f=>({batchId:f.batchId,range:f.range,present:true}))) : undefined;
      return {prefix,appearance,colorZero, facts, batchPresence:ordered.map(batch=>({batchId:batch.id,
        range:coverage.get(batch.id)!.colorRange,codes:sorted(new Set(facts.filter(f=>f.batchId===String(batch.id)).map(f=>f.code)),code=>code)}))};
    });
    const evidence = Object.fromEntries(matrix.map(row=>[row.prefix,{appearance:row.appearance,colorZero:row.colorZero}])) as Record<string,LifecycleGroupEvidence>;
    const shadow = orderUncertain || directory.toUpperCase().endsWith('-ZU100') ? null : compareOrderedLifecycleBatches(inputs,evidence);
    return {directory,orderUncertain,quarantine:directory.toUpperCase().endsWith('-ZU100'),ordered,inputs,matrix,shadow};
  });
  const changes = scopes.flatMap(scope=> (scope.shadow?.comparisons??[]).map((row:Comparison)=>({...row,directory:scope.directory})));
  return {schema,counts,scanRuns,drawings,integrity,scopes,changes};
}

function outlineGap(indexed: number, accepted: number) {
  if (accepted > indexed) throw new Error('More verified batch facts than PDF index entries');
  return indexed - accepted;
}

const [sourceArg, outputArg, mode] = process.argv.slice(2);
if (!sourceArg || !outputArg || !['normal','reverse'].includes(mode)
  || basename(sourceArg)!=='planner.db') throw new Error('usage: <audit planner.db> <output.json> <normal|reverse>');
const source = resolve(sourceArg);
const output = resolve(outputArg);
if (sha(source)!==expectedDatabaseSha || readdirSync(dirname(source)).some(name=>name.startsWith('planner.db-'))) {
  throw new Error('Pinned audit snapshot hash or sidecar check failed');
}
const sandbox = mkdtempSync(join(tmpdir(),'lifecycle-v3-shadow-'));
try {
  const copied = join(sandbox,'planner.db');
  copyFileSync(source,copied);
  const db = new Database(copied, {readonly:true,fileMustExist:true});
  try {
    db.pragma('query_only=ON');
    writeFileSync(output,JSON.stringify(collect(db,mode==='reverse'),null,2)+'\n',{flag:'wx',mode:0o600});
  } finally {
    db.close();
  }
  if (sha(source)!==expectedDatabaseSha || sha(copied)!==expectedDatabaseSha) throw new Error('Audit snapshot changed');
  console.log(JSON.stringify({mode, sourceSHA256: sha(source), copySHA256:sha(copied),
    originalSidecars:readdirSync(dirname(source)).filter(name=>name.startsWith('planner.db-')), output,outputSHA256:sha(output)}));
} finally {
  rmSync(sandbox,{recursive:true,force:true});
}
