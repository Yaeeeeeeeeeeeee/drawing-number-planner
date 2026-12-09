import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDatabase } from '../src/db/database.js';
import { migrateDatabase, CURRENT_SCHEMA_VERSION } from '../src/db/migrations.js';
import { DrawingLifecycleStore } from '../src/core/drawings/drawing-lifecycle-store.js';
import { FileRepository } from '../src/core/files/file-repository.js';
import { FileService } from '../src/core/files/file-service.js';
import { WorkspaceSettingsStore } from '../src/core/files/workspace-settings.js';
import { ProductService } from '../src/core/products/product-service.js';

const [input, workspace, directory, manifestPath] = process.argv.slice(2);
const expected = 'b6d3ec4b32afab3198d3b944c696732f99e304b81e42c3b572f9b780827bdd47';
const hash = (path:string) => createHash('sha256').update(readFileSync(path)).digest('hex');
assert(input && workspace && manifestPath && hash(input)===expected);
assert(directory==='冰柜/SKFZU100JP-ZU100' || directory==='洗碗机/SKDWT040JP-T40');
const temp = realpathSync(tmpdir());
const root = realpathSync(workspace);
assert(root.startsWith(temp+'/dnp-closeout-') && root.endsWith('/library'));
const isolate = mkdtempSync(join(temp,'dnp-closeout-audit-'));
const before = join(isolate,'original.db'), working = join(isolate,'planner.db');
copyFileSync(input,before);
copyFileSync(before,working);
const manifest = JSON.parse(readFileSync(manifestPath,'utf8')) as Array<{batch:string;name:string;sha:string}>;
const db = openDatabase(working);
const cause = (message:string) => assert.fail(message);
try {
  const drawing = (code:string) => db.prepare('select id,status from historical_drawing_numbers where full_code=?').get(code) as {id:number;status:string}|undefined;
  const batchCount = new Set(manifest.map(entry=>entry.batch)).size;
  const protectedRows = () => db.prepare("select id,status from historical_drawing_numbers where full_code not like ? order by id")
    .all(directory.includes('ZU100')?'02.0303.%':'02.0101.%');
  const unrelated = protectedRows();
  assert.deepEqual(migrateDatabase(db,{databaseExists:true,createBackup:()=>assert.equal(hash(before),expected)}),{from:28,to:CURRENT_SCHEMA_VERSION});
  if (directory.includes('ZU100')) {
    const read = (type:string,code:string) => db.prepare('select id from dictionary_items where type=? and code=?').pluck().get(type,code) as number;
    new ProductService(db).create({sku:'SKFZU100JP',model:'ZU100',productCategory:'冰柜',
      brandId:read('brand','02'),productSizeId:read('product_size','0303'),defaultAppearanceId:read('appearance','01')});
  }
  const settings = new WorkspaceSettingsStore(join(isolate,'settings.json'));
  settings.setWorkspaceRoot(root);
  const service = new FileService(new FileRepository(db),settings);
  const result = await service.scanProducts([directory]);
  const indexed = db.prepare(`select relative_path as path,content_sha256 as sha,match_status as match,conversion_type as conversion
    from pdf_files where last_seen_scan_run_id=? and is_present=1`).all(result.scanId) as Array<{path:string;sha:string;match:string;conversion:string}>;
  assert.equal(indexed.length,manifest.length);
  for (const row of indexed) {
    const [batch,name] = row.path.split(/[\\/]/).slice(-2);
    assert.equal(row.sha,manifest.find(entry=>entry.batch===batch&&entry.name===name)?.sha);
  }
  const codeSet = directory.includes('ZU100') ? ['02.0303.010.0402003','02.0303.010.0402004','02.0303.010.0201006','02.0303.010.0201007']
    : ['02.0101.010.0301001','02.0101.011.0301001'];
  const store = new DrawingLifecycleStore(db);
  const rows = codeSet.map(code=>{
    const row = drawing(code) ?? cause(`Missing expected code ${code}`);
    const state = store.read('historical',row.id,result.lifecycle?.workspace);
    return {code,status:row.status,version:state.state,judgment:state.judgmentStatus,reason:state.pendingReason,
      events:state.events.map(e=>({kind:e.kind,batch:e.batchName,replacement:e.replacementCode}))};
  });
  assert.deepEqual(protectedRows(),unrelated);
  if (directory.includes('T40')) {
    assert.equal(rows.length,2);
    assert(rows.every(row=>row.version==='current'&&row.judgment==='normal'&&row.events.length===batchCount),JSON.stringify({rows,diagnostics:result.lifecycle}));
  }
  const count = (table:string)=>db.prepare(`select count(*) from ${table}`).pluck().get();
  const audit = [count('drawing_lifecycle_events'),count('drawing_lifecycle_revisions'),count('drawing_lifecycle_traversal')];
  await service.scanProducts([directory]);
  assert.deepEqual([count('drawing_lifecycle_events'),count('drawing_lifecycle_revisions'),count('drawing_lifecycle_traversal')],audit);
  assert.equal(db.pragma('quick_check',{simple:true}),'ok');
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  assert.equal(hash(before),expected);
  assert.equal(hash(input),expected);
  console.log(JSON.stringify({schema:CURRENT_SCHEMA_VERSION,directory,rows,exactPDFs:indexed.length,matched:indexed.filter(r=>r.match==='matched').length,
    diagnostics:result.lifecycle,audit,sourceSHA:hash(input),unrelatedStateUnchanged:true},null,2));
} finally { db.close(); }
