// @vitest-environment node
import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../../src/db/database';
import { migrateDatabase } from '../../src/db/migrations';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { ProductService } from '../../src/core/products/product-service';
import { ensureProductAppearance } from '../../src/core/products/appearance-identity';
import { BomService } from '../../src/core/bom/bom-service';
import { PlanningService } from '../../src/core/planning/planning-service';
import { FileRepository } from '../../src/core/files/file-repository';
import { FileService } from '../../src/core/files/file-service';
import { WorkspaceSettingsStore } from '../../src/core/files/workspace-settings';
import { DrawingLifecycleStore } from '../../src/core/drawings/drawing-lifecycle-store';

it('derives lifecycle from real closed directories, including an observed empty batch', async () => {
  const dir=mkdtempSync(join(tmpdir(),'planner-lifecycle-'));
  const db=openDatabase(':memory:');
  try {
    const root=join(dir,'library');
    mkdirSync(root);
    migrateDatabase(db,{databaseExists:false,createBackup(){}});
    const d=new DictionaryService(db);
    const brand=d.create({type:'brand',code:'02',name:'演示品牌'}).id;
    const size=d.create({type:'product_size',code:'0101',name:'演示型号'}).id;
    const appearance=d.create({type:'appearance',code:'01',name:'默认外观'}).id;
    const main=d.create({type:'main_category',code:'02',name:'铭牌类'}).id;
    const project=d.create({type:'project_item',code:'01',name:'铭牌',parentId:main}).id;
    const color=d.create({type:'color',code:'0',name:'白色'}).id;
    const p=new ProductService(db).create({sku:'DEMOSKU',model:'MODEL',brandId:brand,productSizeId:size,defaultAppearanceId:appearance,productCategory:'冰柜'});
    ensureProductAppearance(db,p.id);
    const appearanceVersionId=db.prepare("select id from product_appearance_versions where product_id=? and status='current'").pluck().get(p.id) as number;
    const plan=new PlanningService(db);
    const row={clientId:'first',colorId:color,mainCategoryId:main,projectItemId:project};
    const fullCode=plan.preview({productId:p.id,appearanceVersionId,rows:[row]}).rows[0].fullCode;
    const [{id}]=plan.reserve({productId:p.id,appearanceVersionId,rows:[{...row,expectedFullCode:fullCode}]});
    const base=join(root,'冰柜','DEMOSKU-MODEL','03.量产后的变更文件（已量产的产品看最新日期）');
    const write=(name:string)=>{
      const target=join(base,name,`${fullCode}-铭牌（转曲）.pdf`);
      mkdirSync(join(base,name),{recursive:true});
      writeFileSync(target,'%PDF 生命周期夹具');
      return target;
    };
    const original=write('01.20260101');
    const settings=new WorkspaceSettingsStore(join(dir,'settings.json'));
    settings.setWorkspaceRoot(root);
    const service=new FileService(new FileRepository(db),settings);
    const lifecycle=new DrawingLifecycleStore(db);
    await service.scan();
    expect(lifecycle.read('planned',id).state).toBe('current');
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('reserved');
    const bom=new BomService(db);
    const items=[{ projectItemId:project, drawingId:id, usesWhiteMaterial:false }];
    const bomInput={productId:p.id,appearanceVersionId,businessChangeDate:'2026-01-01',expectedCurrentVersionId:null,items};
    const saved=bom.saveVersion(bomInput).version;
    const historicalItems=db.prepare('select * from bom_items where bom_version_id=?').all(saved.id);
    mkdirSync(join(base,'02.20260202'));
    await service.scan();
    expect(lifecycle.read('planned',id).state).toBe('cancelled');
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('voided');
    expect(db.prepare('select * from bom_items where bom_version_id=?').all(saved.id)).toEqual(historicalItems);
    expect(()=>bom.saveVersion({...bomInput,businessChangeDate:'2026-02-02',expectedCurrentVersionId:saved.id})).toThrow(/停用|作废/);
    write('03.20260303');
    await service.scan();
    expect(lifecycle.read('planned',id).events.map(e=>e.kind)).toEqual(['baseline','cancelled','restored']);
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    expect(readFileSync(original,'utf8')).toBe('%PDF 生命周期夹具');
    const archived=join(dir,'archived-fixture');
    renameSync(base,archived);
    await service.scan();
    expect(lifecycle.read('planned',id).state).toBe('pending');
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');

  } finally {
    db.close();
    rmSync(dir,{recursive:true,force:true});
  }
});
