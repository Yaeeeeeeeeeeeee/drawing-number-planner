// @vitest-environment node
import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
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
    const write=(name:string,code=fullCode)=>{
      const target=join(base,name,`${code}-铭牌（转曲）.pdf`);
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
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    const bom=new BomService(db);
    const items=[{ projectItemId:project, drawingId:id, usesWhiteMaterial:false }];
    const bomInput={productId:p.id,appearanceVersionId,businessChangeDate:'2026-01-01',expectedCurrentVersionId:null,items};
    const saved=bom.saveVersion(bomInput).version;
    const historicalItems=db.prepare('select * from bom_items where bom_version_id=?').all(saved.id);
    // Same business slot, different occupied drawing number.
    const replacementRow={...row,clientId:'replacement'};
    const replacementRequest={productId:p.id,appearanceVersionId,rows:[replacementRow]};
    const replacementCode=plan.preview(replacementRequest).rows[0].fullCode;
    const [replacement]=plan.reserve({...replacementRequest,rows:[{...replacementRow,expectedFullCode:replacementCode}]});
    const replacementPdf=write('02.20260202',replacementCode);
    await service.scan();
    expect(lifecycle.read('planned',id)).toMatchObject({state:'replaced',latest:{
      kind:'replaced',replacementId:replacement.id,replacementCode,batchName:'02.20260202',
    }});
    expect(lifecycle.read('planned',replacement.id).state).toBe('current');
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('voided');
    expect(db.prepare('select * from bom_items where bom_version_id=?').all(saved.id)).toEqual(historicalItems);
    write('03.20260303');
    await service.scan();
    expect(lifecycle.read('planned',id).state).toBe('current');
    expect(lifecycle.read('planned',id).events.map(e=>e.kind)).toEqual(['baseline','replaced','restored']);
    expect(lifecycle.read('planned',replacement.id)).toMatchObject({state:'replaced',latest:{
      replacementId:id,replacementCode:fullCode,batchName:'03.20260303',
    }});
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    expect(db.prepare('select * from bom_items where bom_version_id=?').all(saved.id)).toEqual(historicalItems);
    expect(readFileSync(replacementPdf,'utf8')).toBe('%PDF 生命周期夹具');
    mkdirSync(join(base,'04.20260404'));
    const emptyScan = await service.scan();
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    const [candidate] = emptyScan.lifecycle!.emptyCandidates;
    const notePath=join(base,'04.20260404','资料尚未齐全.txt');
    writeFileSync(notePath,'等待定稿');
    const changed=await service.confirmEmptyBatch(emptyScan.scanId,candidate.id);
    expect(changed.lifecycle!.emptyCandidates).toHaveLength(0);
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    await expect(service.confirmEmptyBatch(emptyScan.scanId,candidate.id)).rejects.toThrow(/失效/);
    unlinkSync(notePath);
    const fresh=await service.scan();
    const emptyBatchId = fresh.lifecycle!.emptyCandidates[0].id;
    const closed = await service.confirmEmptyBatch(fresh.scanId,emptyBatchId);
    expect(lifecycle.read('planned',id)).toMatchObject({state:'cancelled',latest:{batchName:'04.20260404'}});
    expect(service.revokeEmptyBatchConfirmation(closed.scanId,emptyBatchId)).toEqual({revoked:true});
    expect(()=>service.revokeEmptyBatchConfirmation(closed.scanId,emptyBatchId)).toThrow(/没有可撤销/);
    expect(lifecycle.read('planned',id)).toMatchObject({state:null,judgmentStatus:'confirmation-required'});
    const reopened = await service.scan();
    expect(lifecycle.read('planned',id)).toMatchObject({state:null,pendingReason:expect.stringContaining('历史证据修订')});
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('voided');
    await service.confirmEmptyBatch(reopened.scanId,emptyBatchId);
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('voided');
    expect(db.prepare('select * from bom_items where bom_version_id=?').all(saved.id)).toEqual(historicalItems);
    expect(bom.saveVersion({...bomInput,businessChangeDate:'2026-02-02',expectedCurrentVersionId:saved.id}).version.items[0])
      .toMatchObject({lifecycleWarning:expect.stringContaining('取消使用')});
    write('05.20260505');
    await service.scan();
    expect(lifecycle.read('planned',id).events.map(e=>e.kind)).toEqual(['baseline','replaced','restored','cancelled','restored']);
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    expect(readFileSync(original,'utf8')).toBe('%PDF 生命周期夹具');
    const secondProject=d.create({type:'project_item',code:'02',name:'独立物料',parentId:main}).id;
    const secondRow={...row,clientId:'second',projectItemId:secondProject};
    const secondRequest={productId:p.id,appearanceVersionId,rows:[secondRow]};
    const secondCode=plan.preview(secondRequest).rows[0].fullCode;
    const [second]=plan.reserve({...secondRequest,rows:[{...secondRow,expectedFullCode:secondCode}]});
    const sourceDir=join(root,'冰柜','DEMOSKU-MODEL','02.未转曲源文件');
    mkdirSync(sourceDir);
    writeFileSync(join(sourceDir,`${secondCode}-独立物料.pdf`),'%PDF 源文件');
    await service.scan();
    expect(lifecycle.read('planned',second.id).events).toEqual([]);
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(second.id)).toBe('reserved');

    const mixed=join(base,'06.20260606');
    mkdirSync(mixed);
    for(let index=0;index<501;index++){
      writeFileSync(join(mixed,`${secondCode}-独立物料-${index}（转曲）.pdf`),'%PDF 可核实定稿');
    }
    const unresolved=join(mixed,'归属未知（转曲）.pdf');
    writeFileSync(unresolved,'%PDF 无有效图号归属');
    const beforeInterrupted = lifecycle.read('planned',id);
    const blocked = new FileService(new FileRepository(db),settings,async () => {
      throw Object.assign(new Error('不能读取 03 批次目录'), { code:'EACCES' });
    });
    await expect(blocked.scan()).rejects.toThrow();
    const controller = new AbortController();
    await expect(service.scan({id:'cancel-03',signal:controller.signal,
      report: progress => { if(progress.phase==='reading')controller.abort(); },
      throwIfCancelled: () => controller.signal.throwIfAborted(),
      beginFinalizing: () => { throw new Error('不得进入提交'); },
    })).rejects.toMatchObject({code:'SCAN_CANCELLED'});
    expect(lifecycle.read('planned',id)).toEqual(beforeInterrupted);
    expect(lifecycle.read('planned',second.id).events).toEqual([]);
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(second.id)).toBe('reserved');
    await service.scan();
    expect(lifecycle.read('planned',second.id).events).toEqual([]);
    expect(lifecycle.read('planned',second.id).state).toBeNull();
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(second.id)).toBe('reserved');
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');
    expect(db.prepare('select count(*) from drawing_lifecycle_traversal').pluck().get()).toBeGreaterThan(0);
    await service.scan();
    expect(lifecycle.read('planned',second.id).events).toEqual([]);

    const archived=join(dir,'archived-fixture');
    renameSync(base,archived);
    await service.scan();
    expect(lifecycle.read('planned',id).state).toBeNull();
    expect(db.prepare('select status from drawing_numbers where id=?').pluck().get(id)).toBe('active');

  } finally {
    db.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

it('uses the PDF index batch and product identity across seven category directories', async () => {
  const root = mkdtempSync(join(tmpdir(),'planner-seven-categories-'));
  const db = openDatabase(':memory:');
  try {
    migrateDatabase(db,{databaseExists:false,createBackup(){}});
    const dict = new DictionaryService(db);
    const brandId = dict.create({type:'brand',code:'02',name:'测试品牌'}).id;
    const productSizeId = dict.create({type:'product_size',code:'0101',name:'测试尺寸'}).id;
    const defaultAppearanceId = dict.create({type:'appearance',code:'01',name:'测试外观'}).id;
    const categories = ['冰柜','冰箱','空气炸锅','吸尘器','洗碗机','洗衣机','制冰机'];
    for (const [index,productCategory] of categories.entries()) {
      const sku = 'S'+index, model = 'M'+index;
      new ProductService(db).create({sku,model,brandId,productSizeId,defaultAppearanceId,productCategory});
      const batch = join(root,productCategory,sku+'-'+model,'03.量产后的变更文件（已量产的产品看最新日期）','00.首批大货');
      mkdirSync(batch,{recursive:true});
      writeFileSync(join(batch,'定稿（转曲）.pdf'),'%PDF-1.4\n合成');
    }
    const settings = new WorkspaceSettingsStore(join(root,'settings.json'));
    settings.setWorkspaceRoot(root);
    const result = await new FileService(new FileRepository(db),settings).scan();
    expect(result.lifecycle).toMatchObject({discovered:7,recognized:7,productResolved:7,registered:7,newEvents:0});
    expect(db.prepare('select count(distinct material_batch_id) from pdf_files').pluck().get()).toBe(7);
  } finally { db.close(); rmSync(root,{recursive:true,force:true}); }
});
