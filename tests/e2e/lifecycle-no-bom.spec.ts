import { test, expect } from '@playwright/test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startServer } from '../../src/server/start-server';
import { openDatabase } from '../../src/db/database';
import { ProductService } from '../../src/core/products/product-service';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { WorkspaceSettingsStore } from '../../src/core/files/workspace-settings';
import { resolveAppPaths } from '../../src/core/config/app-paths';
import { PRODUCTION_CHANGE_DIRECTORIES } from '../../src/core/files/material-directory-policy';

test('reconstructs five closed batches through the user interface without a BOM',async({page},testInfo)=>{
  test.setTimeout(90000);
  const dir=mkdtempSync(join(tmpdir(),'planner-ui-closed-'));
  const paths=resolveAppPaths(dir);
  const root=join(dir,'资料');
  mkdirSync(root);
  new WorkspaceSettingsStore(paths.settings).setWorkspaceRoot(root);
  const server=await startServer({dataDir:dir,port:0,rendererDir:resolve('dist/renderer')});
  const db=openDatabase(paths.database);
  try {
    const dict=new DictionaryService(db);
    const brandId=dict.create({type:'brand',code:'02',name:'合成品牌'}).id;
    const productSizeId=dict.create({type:'product_size',code:'0101',name:'合成型号'}).id;
    const defaultAppearanceId=dict.create({type:'appearance',code:'01',name:'合成外观'}).id;
    const main=dict.create({type:'main_category',code:'02',name:'铭牌类'}).id;
    dict.create({type:'project_item',code:'01',name:'铭牌',parentId:main});
    dict.create({type:'color',code:'0',name:'白色'});
    const product=new ProductService(db).create({brandId,productSizeId,defaultAppearanceId,sku:'DEMO',model:'MODEL',productCategory:'冰柜'});
    const A='02.0101.010.0201001', B='02.0101.010.0201002';
    const names=['00.首批大货','01.20250806','02.20250922','03.20260422','04.20261105'];
    names.forEach((name,index)=>{
      const batch=join(root,'冰柜','DEMO-MODEL',PRODUCTION_CHANGE_DIRECTORIES[0],name);
      mkdirSync(batch,{recursive:true});
      writeFileSync(join(batch,[A,B,A,A,B][index]+'（转曲）.pdf'),'%PDF-1.4\n合成定稿');
    });
    const navigate=async(name:string)=>{
      await page.goto(server.url);
      await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true}).click();
    };
    const scan=async()=>{
      await navigate('PDF 文件中心');
      await page.getByRole('button',{name:'扫描资料库',exact:true}).click();
      const details=page.getByRole('button',{name:'详细信息',exact:true});
      if(await details.getAttribute('aria-expanded')!=='true') await details.click();
      await expect(page.getByText(/生命周期扫描诊断/)).toBeVisible();
    };
    await scan();
    await navigate('产品档案');
    await page.getByRole('button',{name:'编辑 MODEL'}).click();
    await page.getByLabel('新外观名称').fill('第一版');
    await page.getByRole('combobox',{name:'外观编码',exact:true}).selectOption(String(defaultAppearanceId));
    await page.getByRole('button',{name:'保存外观草稿'}).click();
    await page.getByRole('button',{name:'编辑外观草稿 第一版'}).click();
    await page.getByLabel('新外观名称').fill('核定外观');
    await page.getByRole('button',{name:'保存草稿修改'}).click();
    await page.getByRole('button',{name:'预览并启用 核定外观'}).click();
    await page.getByRole('button',{name:'确认启用此外观'}).click();
    await expect(page.getByText('V1 · 当前外观',{exact:false})).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('appearance.png')});
    for(const code of [A,B]){
      await navigate('图号库');
      await page.getByRole('button',{name:code,exact:true}).click();
      await page.getByRole('button',{name:'改变产品所属'}).click();
      await page.getByLabel('关联产品型号').selectOption(String(product.id));
      await page.getByLabel('关联外观版本').selectOption({label:'核定外观'});
      await page.getByLabel('关联修正原因').fill('隔离资料核对');
      await page.screenshot({path:testInfo.outputPath('binding.png')});
      await page.getByRole('button',{name:'确认修正关联'}).click();
      await expect(page.getByText('已关联外观版本',{exact:true})).toBeVisible();
      await page.getByRole('button',{name:'改变产品所属'}).click();
      await expect(page.getByLabel('关联外观版本').locator('option:checked')).toHaveText('核定外观');
    }
    await scan();
    await page.getByText(/生命周期扫描诊断/).click();
    await page.screenshot({path:testInfo.outputPath('scan.png')});
    await navigate('图号库');
    await page.getByRole('button',{name:A,exact:true}).click();
    const section=page.getByRole('heading',{name:'03 批次使用记录'}).locator('..');
    await expect(section.getByText('重新投入使用',{exact:true})).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('timeline.png')});
    expect(db.prepare("select kind from drawing_lifecycle_events where record_id=(select id from historical_drawing_numbers where full_code=?) order by id").pluck().all(A)).toEqual(['baseline','replaced','restored','continued','replaced']);
    mkdirSync(join(root,'冰柜','DEMO-MODEL',PRODUCTION_CHANGE_DIRECTORIES[0],'05.20261201'));
    await scan();
    await page.getByText(/生命周期扫描诊断/).click();
    const confirmEmpty=page.getByRole('button',{name:'确认空批次已结案'});
    page.once('dialog',dialog=>dialog.dismiss());
    await confirmEmpty.click();
    expect(db.prepare("select count(*) from drawing_lifecycle_events where kind='cancelled'").pluck().get()).toBe(0);
    page.once('dialog',dialog=>dialog.accept());
    await confirmEmpty.click();
    await expect.poll(()=>db.prepare("select count(*) from drawing_lifecycle_events where kind='cancelled'").pluck().get()).toBe(1);
    expect(db.prepare('select count(*) from bom_versions').pluck().get()).toBe(0);
  } finally {db.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
