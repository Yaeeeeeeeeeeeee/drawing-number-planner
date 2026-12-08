import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, constants, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db/database.js';
import { migrateDatabase } from '../src/db/migrations.js';
import { reconcileDrawingLifecycleScan } from '../src/core/drawings/drawing-lifecycle-scan.js';
import { DrawingQueryService } from '../src/core/drawings/drawing-query-service.js';
import { DrawingLifecycleStore } from '../src/core/drawings/drawing-lifecycle-store.js';
import { FileRepository } from '../src/core/files/file-repository.js';
import { FileService } from '../src/core/files/file-service.js';
import { WorkspaceSettingsStore } from '../src/core/files/workspace-settings.js';
import { DictionaryService } from '../src/core/dictionaries/dictionary-service.js';
import { ProductService } from '../src/core/products/product-service.js';

const source = process.argv[2];
const expectedSHA = 'b6d3ec4b32afab3198d3b944c696732f99e304b81e42c3b572f9b780827bdd47';
const sha = (path:string) => createHash('sha256').update(readFileSync(path)).digest('hex');
assert(source && sha(source)===expectedSHA, 'Expected the pinned authorized audit copy');
const isolated = mkdtempSync(join(tmpdir(),'dnp-stage4-'));
const snapshot = join(isolated,'original-schema28.db');
copyFileSync(source,snapshot,constants.COPYFILE_EXCL);
const file = join(isolated,'planner.db');
const failedFile = join(isolated,'failure-fixture.db');
copyFileSync(snapshot,file,constants.COPYFILE_EXCL);
copyFileSync(snapshot,failedFile,constants.COPYFILE_EXCL);

const failed = openDatabase(failedFile);
try {
  failed.exec("create trigger fail29 before insert on schema_migrations when new.version=29 begin select raise(abort,'injected stage4 rollback'); end");
  assert.throws(()=>migrateDatabase(failed,{databaseExists:true,createBackup:()=>{}}),/injected stage4 rollback/);
  assert.equal(failed.prepare('select max(version) from schema_migrations').pluck().get(),28);
  assert.equal(failed.prepare("select count(*) from sqlite_master where name='drawing_lifecycle_traversal'").pluck().get(),0);
} finally { failed.close(); }

const db = openDatabase(file);
const count = (name:string) => db.prepare(`select count(*) from ${name}`).pluck().get();
const schema = () => db.prepare('select max(version) from schema_migrations').pluck().get();
try {
  const original = db.prepare('select id,status from historical_drawing_numbers order by id').all();
  const originalEvents = count('drawing_lifecycle_events');
  const originalPDFs = db.prepare('select * from pdf_files order by id').all();
  const oldBatchPaths = db.prepare('select relative_path from material_batches').pluck().all() as string[];
  assert.equal(oldBatchPaths.length,153);
  assert.equal(schema(),28);
  assert.deepEqual(migrateDatabase(db,{databaseExists:true,createBackup:()=>assert.equal(sha(snapshot),expectedSHA)}),{from:28,to:29});
  assert.deepEqual(migrateDatabase(db,{databaseExists:true,createBackup:()=>{throw Error('unexpected additional backup');}}),{from:29,to:29});
  const rejection = reconcileDrawingLifecycleScan(db,'isolated-historical-audit',oldBatchPaths,1,'2026-12-08T00:00:00.000Z');
  assert.equal(rejection.newEvents,0);
  assert.equal(count('drawing_lifecycle_traversal'),0);
  assert.deepEqual(db.prepare('select id,status from historical_drawing_numbers order by id').all(),original);
  assert.equal(count('drawing_lifecycle_events'),originalEvents);
  assert.deepEqual(db.prepare('select * from pdf_files order by id').all(),originalPDFs);
  console.log(JSON.stringify({schema:schema(),rejection,originalPDFCount:originalPDFs.length,originalStatusRows:original.length}));

  const catalog = new DictionaryService(db);
  const brandId = Number(db.prepare("select id from dictionary_items where type='brand' and code='02'").pluck().get());
  const appearanceId = Number(db.prepare("select id from dictionary_items where type='appearance' and code='01'").pluck().get());
  const productSizeId = catalog.create({type:'product_size',code:'9901',name:'阶段4合成尺寸'}).id;
  new ProductService(db).create({sku:'V3TEST',model:'S4',productCategory:'隔离测试',brandId,productSizeId,defaultAppearanceId:appearanceId});
  const root = join(isolated,'fixture-library');
  const relativeProduct = '隔离测试/V3TEST-S4';
  const productsRoot = join(root,relativeProduct);
  const production = join(productsRoot,'03.量产后的变更文件（已量产的产品看最新日期）');
  mkdirSync(production,{recursive:true});
  const localSettings = new WorkspaceSettingsStore(join(isolated,'settings.json'));
  localSettings.setWorkspaceRoot(root);
  const service = new FileService(new FileRepository(db),localSettings);
  const lifecycle = new DrawingLifecycleStore(db);
  const byCode = (code:string) => db.prepare('select id,status from historical_drawing_numbers where full_code=?').get(code) as {id:number;status:string}|undefined;
  const capture = (step:string, ...codes:string[]) => console.log(JSON.stringify({step,
    rows:codes.map(code=>{const row=byCode(code);return {code,row, trace:row && lifecycle.read('historical',row.id)};})}));
  const a='02.9901.010.0201001',b='02.9901.010.0201002';
  const makeFile = (folder:string,code:string, outlined=true) => {
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,`${code}-铭牌${outlined?'（转曲）':''}.pdf`),'%PDF-1.4\n% isolated test fixture\n%%EOF\n');
  };
  const scan = () => service.scanProducts([relativeProduct]);
  makeFile(join(production,'00.首批大货'),a);
  await scan(); capture('initial',a);
  assert.equal(byCode(a)?.status,'active');
  assert.equal(lifecycle.read('historical',byCode(a)!.id).state,'current');
  makeFile(join(production,'01.20260610'),b);
  await scan(); capture('replaced',a,b);
  assert.equal(byCode(a)?.status,'inactive');
  assert.equal(lifecycle.read('historical',byCode(a)!.id).state,'replaced');
  makeFile(join(production,'02.20260620'),a);
  await scan(); capture('restored',a,b);
  assert.equal(lifecycle.read('historical',byCode(a)!.id).latest?.kind,'restored');
  const empty = join(production,'03.20260701');
  mkdirSync(empty);
  const waiting = await scan();
  assert.equal(byCode(a)?.status,'active');
  const candidate = waiting.lifecycle?.emptyCandidates[0];
  assert(candidate);
  await service.confirmEmptyBatch(waiting.scanId,candidate.id);
  capture('cancelled',a,b);
  assert.equal(byCode(a)?.status,'inactive');
  assert.equal(lifecycle.read('historical',byCode(a)!.id).state,'cancelled');
  makeFile(join(production,'04.20260702'),a);
  await scan(); capture('returned-after-absence',a);
  const query = new DrawingQueryService(db,()=>root);
  query.updateHistoricalStatus(byCode(a)!.id,'inactive');
  makeFile(join(production,'05.20260703'),a);
  await scan(); capture('manual-suspension-preserved',a);
  assert.equal(byCode(a)?.status,'inactive');
  const events=count('drawing_lifecycle_events');
  await scan();
  assert.equal(count('drawing_lifecycle_events'),events);
  assert.deepEqual(db.prepare('select id,status from historical_drawing_numbers where id<=779 order by id').all(),original);
  assert.deepEqual(db.prepare('select * from pdf_files where id<=2630 order by id').all(),originalPDFs);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  assert.equal(db.pragma('quick_check',{simple:true}),'ok');
  console.log(JSON.stringify({isolated,schema:schema(),statusEventCount:count('drawing_lifecycle_status_events'),
    lifecycleEventCount:events,scanProofCount:count('drawing_lifecycle_traversal'),consistency:'ok',snapshotSHA:sha(snapshot),sourceSHA:sha(source)}));
} finally {db.close();}
