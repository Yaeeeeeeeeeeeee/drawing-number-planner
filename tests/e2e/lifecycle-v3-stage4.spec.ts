import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { DrawingQueryService } from '../../src/core/drawings/drawing-query-service';
import { FileRepository } from '../../src/core/files/file-repository';
import { FileService } from '../../src/core/files/file-service';
import { WorkspaceSettingsStore } from '../../src/core/files/workspace-settings';
import { ProductService } from '../../src/core/products/product-service';
import { openDatabase } from '../../src/db/database';
import { startServer } from '../../src/server/start-server';

test('shows actual replacement, restoration and manual stop independently in drawing details', async ({page},info) => {
  const directory=mkdtempSync(join(tmpdir(),'stage4-browser-'));
  const server=await startServer({dataDir:directory,port:0,rendererDir:resolve('dist/renderer')});
  const db=openDatabase(join(directory,'planner.db'));
  try {
    const dict=new DictionaryService(db);
    const brandId=dict.create({type:'brand',code:'02',name:'样本品牌'}).id;
    const productSizeId=dict.create({type:'product_size',code:'9901',name:'样本尺寸'}).id;
    const defaultAppearanceId=dict.create({type:'appearance',code:'01',name:'样本外观'}).id;
    const mainId=dict.create({type:'main_category',code:'02',name:'标签'}).id;
    dict.create({type:'project_item',code:'01',name:'铭牌',parentId:mainId});
    dict.create({type:'color',code:'0',name:'白色'});
    new ProductService(db).create({sku:'V3TEST',model:'S4',productCategory:'隔离测试',brandId,productSizeId,defaultAppearanceId});
    const root=join(directory,'fixtures');
    mkdirSync(root);
    const settings=new WorkspaceSettingsStore(join(directory,'settings.json'));
    settings.setWorkspaceRoot(root);
    const files=new FileService(new FileRepository(db),settings);
    const a='02.9901.010.0201001';
    const b='02.9901.010.0201002';
    for(const [batch,code] of [['00.首批大货',a],['01.20260610',b],['02.20260620',a]]) {
      const path=join(root,'隔离测试','V3TEST-S4','03.量产后的变更文件（已量产的产品看最新日期）',batch);
      mkdirSync(path,{recursive:true});
      writeFileSync(join(path,code+'-铭牌（转曲）.pdf'),'%PDF-1.4\n%%EOF\n');
      await files.scan();
    }
    const id=db.prepare('select id from historical_drawing_numbers where full_code=?').pluck().get(a) as number;
    const query = new DrawingQueryService(db,()=>root);
    const row=query.get(-id);
    expect(row.lifecycle?.events.map(event=>event.kind)).toEqual(['baseline','replaced','restored']);
    await page.setViewportSize({width:1100,height:1840});
    await page.goto(server.url);
    await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'图号库',exact:true}).click();
    await page.getByRole('button',{name:a,exact:true}).click();
    const timeline=page.getByRole('list',{name:'批次生命周期'});
    await expect(timeline.getByText('2026-06-20',{exact:true})).toBeVisible();
    await expect(timeline.getByRole('button',{name:`查看 ${b}`})).toBeVisible();
    const panel = page.getByRole('complementary',{name:'图号详情'});
    await expect(panel.locator('.drawing-version-badge')).toHaveText('当前使用');
    await expect(panel.locator('.drawing-detail-overview > div')).toHaveCount(4);
    await expect(panel.getByText('图号编码外观',{exact:true})).toBeVisible();
    await expect(panel.getByRole('heading',{level:3}).allTextContents()).resolves.toEqual(
      expect.arrayContaining(['01 基础信息','02 文件信息','03 批次使用记录','04 BOM关联','05 状态与操作']),
    );
    expect(await panel.evaluate(element=>{
      const {left,top}=element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left+32,top+44));
    })).toBe(true);
    await panel.screenshot({path:info.outputPath('阶段4-当前使用.png'),animations:'disabled'});
    await timeline.getByRole('button',{name:`查看 ${b}`}).click();
    await expect(panel.getByRole('heading',{name:b,exact:true})).toBeVisible();
    await expect(panel.locator('.drawing-version-badge')).toHaveText('已被替代');
    await panel.screenshot({path:info.outputPath('阶段4-已被替代.png'),animations:'disabled'});
    query.updateHistoricalStatus(id,'inactive');
    await page.reload();
    await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'图号库',exact:true}).click();
    await page.getByRole('button',{name:a,exact:true}).click();
    await expect(timeline.getByText('人工业务状态变更')).toBeVisible();
    await expect(panel.locator('.drawing-judgment-note')).toContainText(/人工业务状态.*冲突/);
    await panel.screenshot({path:info.outputPath('阶段4-人工停用待确认.png'),animations:'disabled'});
  } finally {
    db.close();
    await server.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
