import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlannerDatabase } from '../../src/db/database.js';
import { migrateDatabase } from '../../src/db/migrations.js';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service.js';
import { ProductService } from '../../src/core/products/product-service.js';
import { ensureProductAppearance } from '../../src/core/products/appearance-identity.js';
import { DrawingLifecycleStore } from '../../src/core/drawings/drawing-lifecycle-store.js';
import { FileRepository } from '../../src/core/files/file-repository.js';
import { FileService } from '../../src/core/files/file-service.js';
import { WorkspaceSettingsStore } from '../../src/core/files/workspace-settings.js';

export function legacyLifecycleFixture(db: PlannerDatabase, directory: string) {
  const migration = { databaseExists: false, createBackup() {} };
  migrateDatabase(db, migration);
  const tables = db.prepare("select name from sqlite_master where type='table' and name like 'drawing_lifecycle_%'").pluck().all() as string[];
  for (const table of tables) db.exec(`drop table "${table}"`);
  db.exec('delete from schema_migrations where version>=28');

  const dictionary = new DictionaryService(db);
  const brand = dictionary.create({ type:'brand',code:'02',name:'合成品牌' }).id;
  const size = dictionary.create({ type:'product_size',code:'0101',name:'合成产品' }).id;
  const appearance = dictionary.create({ type:'appearance',code:'01',name:'基础外观' }).id;
  const main = dictionary.create({ type:'main_category',code:'02',name:'标签' }).id;
  const project = dictionary.create({ type:'project_item',code:'01',name:'铭牌',parentId:main }).id;
  const sticker = dictionary.create({ type:'project_item',code:'02',name:'贴纸',parentId:main }).id;
  dictionary.create({ type:'main_category',code:'03',name:'其他资料' });
  dictionary.create({ type:'color',code:'0',name:'白色' });
  const product = new ProductService(db).create({ sku:'FIX-SKU',model:'FIX-M',brandId:brand,productSizeId:size,defaultAppearanceId:appearance,productCategory:'合成类目' });
  ensureProductAppearance(db, product.id);
  const version = db.prepare('select id from product_appearance_versions where product_id=?').pluck().get(product.id);
  const historical = db.prepare(`insert into historical_drawing_numbers(full_code,brand_code,product_size_code,appearance_code,color_code,
    main_category_code,project_item_code,sequence,product_id,first_seen_at,last_seen_at)
    values (?,'02','0101','01','0','02',?,?,?,'2026-01-01','2026-01-01')`);
  const a = '02.0101.010.0201001', b = '02.0101.010.0201002', unknown = '02.0101.010.0202001';
  const sameSlot = '02.0101.010.0201003';
  historical.run(sameSlot,'01',3,product.id);
  const shared = '02.0101.010.0202002', unmapped = '02.0101.010.0399001';
  const sharedId = Number(historical.run(shared,'02',2,product.id).lastInsertRowid);
  const unmappedId = Number(historical.run(unmapped,'99',1,product.id).lastInsertRowid);
  db.prepare("update historical_drawing_numbers set main_category_code='03' where id=?").run(unmappedId);
  const otherVersion = db.prepare(`insert into product_appearance_versions(product_id,version_number,appearance_id,label,status,created_at)
    values(?,2,?,'已确认的另一外观','historical','2026-01-01')`).run(product.id,appearance).lastInsertRowid;
  const aId = Number(historical.run(a,'01',1,product.id).lastInsertRowid);
  const bId = Number(historical.run(b,'01',2,product.id).lastInsertRowid);
  const unknownId = Number(historical.run(unknown,'02',1,product.id).lastInsertRowid);
  const bom = db.prepare(`insert into bom_versions(product_id,appearance_version_id,version_number,business_change_date,created_at)
    values(?,?,?,'2026-01-01','2026-01-01')`);
  const bomItem = db.prepare('insert into bom_items(bom_version_id,project_item_id,historical_drawing_id,quantity) values(?,?,?,1)');
  bomItem.run(bom.run(product.id,version,1).lastInsertRowid,project,aId);
  bomItem.run(bom.run(product.id,version,2).lastInsertRowid,project,bId);
  bomItem.run(bom.run(product.id,version,3).lastInsertRowid,sticker,sharedId);
  bomItem.run(bom.run(product.id,otherVersion,4).lastInsertRowid,sticker,sharedId);
  const preserved = db.prepare('select * from bom_items order by id');
  const bomBefore = preserved.all();
  const upgraded = migrateDatabase(db,{ ...migration,databaseExists:true });

  const root = join(directory,'library');
  mkdirSync(root);
  const productPath = join(root,'合成类目','FIX-SKU-FIX-M');
  const production = join(productPath,'03.量产后的变更文件（已量产的产品看最新日期）');
  function batch(name: string, ...codes: string[]) {
    const target = join(production,name);
    mkdirSync(target,{recursive:true});
    for (const code of codes) writeFileSync(join(target,`${code}（转曲）.pdf`),'%PDF 合成定稿');
  }
  const settings = new WorkspaceSettingsStore(join(directory,'settings.json'));
  settings.setWorkspaceRoot(root);
  const scan = new FileService(new FileRepository(db),settings);
  const lifecycle = new DrawingLifecycleStore(db);
  const status = db.prepare('select status from historical_drawing_numbers where id=?').pluck();
  batch('01.20260101',a,unknown,shared,unmapped);
  return {upgraded,a,b,unknown,shared,unmapped,sameSlot,productId:product.id,project,aId,bId,unknownId,sharedId,unmappedId,
    scan,lifecycle,status,production,productPath,batch,preserved,bomBefore};
}
