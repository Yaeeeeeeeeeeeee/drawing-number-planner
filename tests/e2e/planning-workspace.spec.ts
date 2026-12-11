import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'vite';
import {expect,test,type Page} from '@playwright/test';
import {startServer} from '../../src/server/start-server';
import {openDatabase} from '../../src/db/database';
import {DictionaryService} from '../../src/core/dictionaries/dictionary-service';
import {ProductService} from '../../src/core/products/product-service';
import {PlanningService} from '../../src/core/planning/planning-service';
import {PlanningDraftStore} from '../../src/core/planning/planning-draft-store';
import {PackagingCatalogService} from '../../src/core/packaging/packaging-catalog';

async function fixture() {
  const data=mkdtempSync(join(tmpdir(),'planning-workbench-e2e-')),root=join(data,'library');mkdirSync(root);
  writeFileSync(join(data,'settings.json'),JSON.stringify({workspaceRoot:root}));
  const server=await startServer({port:0,dataDir:data,allowedOrigins:['http://127.0.0.1:5174']});
  const vite=await createServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:5174,strictPort:true,proxy:{'/api':server.url}}});
  const db=openDatabase(join(data,'planner.db')),dict=new DictionaryService(db);
  const brand=dict.create({type:'brand',code:'02',name:'SAMKYO'}),appearance=dict.create({type:'appearance',code:'01',name:'标准外观'});
  const white=dict.create({type:'color',code:'0',name:'白色'}),black=dict.create({type:'color',code:'1',name:'黑色'}),main=dict.create({type:'main_category',code:'02',name:'铭牌类'});
  const label=dict.create({type:'project_item',code:'01',name:'铭牌',parentId:main.id}),panel=dict.create({type:'project_item',code:'02',name:'面板',parentId:main.id});
  const products=['T40','T60','D4P'].map((model,index)=>{
    const size=dict.create({type:'product_size',code:`010${index+1}`,name:`洗碗机 ${model}`});
    return new ProductService(db).create({sku:`ACCEPT-${model}`,model,brandId:brand.id,productSizeId:size.id,defaultAppearanceId:appearance.id,productCategory:index===1?'空气炸锅':'洗碗机'});
  });
  await vite.listen();
  return {data,db,products,white,black,main,label,panel,close:async()=>{await vite.close();await server.close();db.close();rmSync(data,{recursive:true,force:true});}};
}
async function planning(page:Page) {
  await page.goto('http://127.0.0.1:5174/');
  const nav=page.getByRole('navigation',{name:'主导航'});if(!await nav.isVisible())await page.getByRole('button',{name:'展开导航',exact:true}).click();
  await nav.getByRole('button',{name:'图号规划 / 更新包材',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:/T40/})).toBeEnabled();
}
async function fields(page:Page,main:number,project:number,color:number) {
  await page.getByRole('combobox',{name:'第 1 行主类别',exact:true}).selectOption(String(main));
  await page.getByRole('combobox',{name:'第 1 行项目明细',exact:true}).selectOption(String(project));
  await page.getByRole('combobox',{name:'第 1 行颜色',exact:true}).selectOption(String(color));
}
const evidence=join(process.cwd(),'test-results','confirmed-requirements');

async function capture(page: Page, name: string, widths: number[]) {
  mkdirSync(evidence,{recursive:true});
  for (const width of widths) {
    await page.setViewportSize({width,height:1000});
    if(width < 1024) {
      await expect(page.locator('.app-shell')).toHaveClass(/navigation-overlay/);
      const close=page.getByRole('button',{name:'关闭导航',exact:true});
      if(await close.isVisible())await close.click();
      await expect(page.locator('.navigation-backdrop')).toHaveCount(0);
    }
    await expect.poll(()=>page.locator('.planning-check-group .table-wrap').evaluateAll(
      tables=>tables.every(table=>table.scrollWidth <= table.clientWidth + 1))).toBe(true);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:join(evidence,`unified-${name}-${width}.png`)});
  }
}

test('single product restores its legacy draft and reserves only after explicit confirmation',async({page})=>{
  const f=await fixture();
  try{
    const service=new PlanningService(f.db);
    const input={productId:f.products[0].id,rows:[{clientId:'baseline',colorId:f.white.id,mainCategoryId:f.main.id,projectItemId:f.label.id}]};
    const checked=service.preview(input),baseline=service.reserve({...input,rows:[{...input.rows[0],expectedFullCode:checked.rows[0].fullCode}]})[0];
    const drafts=new PlanningDraftStore(join(f.data,'planning-drafts.json'));
    drafts.save('new',{step:2,activeProductId:f.products[0].id,groups:[{productId:f.products[0].id,rows:[
      {clientId:'old',mainCategoryId:f.main.id,projectItemId:f.label.id,colorId:f.black.id},
    ]}]},0);
    await page.setViewportSize({width:1600,height:1000});await planning(page);
    await expect(page.getByRole('checkbox',{name:'第 1 行独立占号'})).not.toBeChecked();
    await capture(page,'single-input',[1600]);
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await expect(page.getByText('共用已有图号',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'确认占号',exact:true})).toBeDisabled();
    await capture(page,'single-review',[1600]);
    await page.getByRole('button',{name:'上一步',exact:true}).click();
    await page.getByRole('textbox',{name:'第 1 行备注'}).fill('回到第一步保留修改');
    await expect.poll(()=>drafts.read('unified')?.input.groups[0].rows[0].notes).toBe('回到第一步保留修改');
    await page.reload();
    await expect(page.getByRole('textbox',{name:'第 1 行备注'})).toHaveValue('回到第一步保留修改');
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await expect(page.getByText('共用已有图号',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'重新检查全部项目'}).click();
    await expect(page.getByText('共用已有图号',{exact:true})).toBeVisible();
    expect(f.db.prepare('select count(*) n from drawing_numbers').get()).toEqual({n:1});
    await page.getByRole('checkbox',{name:'已核对本次占号清单'}).check();
    await page.getByRole('button',{name:'确认占号',exact:true}).click();
    await expect(page.getByRole('region',{name:'本次占号结果'})).toBeVisible();
    expect(f.db.prepare('select count(*) n from drawing_numbers').get()).toEqual({n:1});
    await page.getByRole('button',{name:'查看 T40 图号库'}).click();
    await expect(page.getByRole('heading',{name:baseline.fullCode,exact:true})).toBeVisible();
    expect(f.db.pragma('foreign_key_check')).toEqual([]);
  }finally{await f.close();}
});

test('three product cards retain independent projects, diagnosis and aligned checks across window sizes',async({page})=>{
  test.setTimeout(60_000);
  const f=await fixture();
  try{
    const template=new PackagingCatalogService(f.db,f.data).uploadTemplate({name:'面板模板',mainCategoryId:f.main.id,projectItemId:f.panel.id,brandIds:[],productIds:[],fields:[{objectName:'图号',sourceKey:'drawingNumber',required:true}],requiredFonts:[],status:'active'},{fileName:'panel.ait',buffer:Buffer.from('Isolated template fixture')});
    const drafts=new PlanningDraftStore(join(f.data,'planning-drafts.json'));
    drafts.save('batch',{step:2,activeProductId:f.products[0].id,groups:[{productId:f.products[0].id,rows:[
      {clientId:'legacy-batch',mainCategoryId:f.main.id,projectItemId:f.label.id,colorId:f.white.id},
    ]}]},0);
    await page.setViewportSize({width:1600,height:1000});await planning(page);
    const chooser=page.getByRole('group',{name:'产品型号',exact:true});
    const cards=page.getByRole('region',{name:'产品档案信息'});
    const card=(model:string)=>cards.getByRole('button',{name:new RegExp(model)});
    await expect(chooser.getByRole('checkbox',{name:/T40/})).toBeChecked();
    await expect(card('T40')).toContainText('已配置 1 项');
    await chooser.getByRole('searchbox',{name:'搜索型号'}).fill('T60');
    await chooser.getByRole('button',{name:'全选当前结果'}).click();
    await chooser.getByRole('searchbox',{name:'搜索型号'}).clear();
    await chooser.getByRole('checkbox',{name:/D4P/}).check();
    await card('T60').click();
    await page.getByRole('button',{name:'从包材模板导入',exact:true}).click();
    await page.getByRole('combobox',{name:'包材模板',exact:true}).selectOption(String(template.id));
    await page.getByRole('button',{name:'导入项目',exact:true}).click();
    await expect(page.getByRole('combobox',{name:'第 1 行项目明细',exact:true})).toHaveValue(String(f.panel.id));
    await expect(card('T60')).toContainText('待配置');
    await card('D4P').click();
    await chooser.getByRole('checkbox',{name:/D4P/}).uncheck();
    await expect(card('D4P')).toHaveCount(0);
    await chooser.getByRole('checkbox',{name:/D4P/}).check();
    await card('D4P').click();
    await fields(page,f.main.id,f.panel.id,f.white.id);
    await card('T40').click();
    await expect(card('T40')).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('combobox',{name:'第 1 行项目明细',exact:true})).toHaveValue(String(f.label.id));
    await expect(chooser.getByRole('status')).toHaveText('已选 3 个型号');
    await capture(page,'multi-input',[1600,1280,800]);
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await expect(page.getByText('可占用',{exact:true})).toHaveCount(2);
    await page.getByRole('checkbox',{name:'仅看未通过',exact:true}).check();
    await expect(page.getByText('可占用',{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'去补充',exact:true}).click();
    await expect(card('T60')).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('combobox',{name:'第 1 行主类别',exact:true})).toBeFocused();
    await page.getByRole('combobox',{name:'第 1 行颜色',exact:true}).selectOption(String(f.white.id));
    await page.getByRole('button',{name:'下一步',exact:true}).click();
    await page.getByRole('checkbox',{name:'仅看未通过',exact:true}).uncheck();
    await expect(page.getByText('可占用',{exact:true})).toHaveCount(3);
    await expect.poll(()=>drafts.read('unified')?.input.step).toBe(3);
    await page.reload();
    await expect(page.locator('.app-shell')).toHaveClass(/navigation-overlay/);
    await page.getByRole('button',{name:'关闭导航',exact:true}).click();
    await expect(page.getByRole('button',{name:'检查与确认占号',exact:true})).toHaveAttribute('aria-current','step');
    await expect(page.getByRole('button',{name:'确认占号',exact:true})).toBeDisabled();
    await expect(page.getByText('可占用',{exact:true})).toHaveCount(3);
    await capture(page,'multi-review',[1600,1280,800]);
    const table=page.getByRole('region',{name:'T40 检查结果'}).getByRole('table');
    const alignments={project:'left',color:'center',drawingNo:'left',sequence:'center',status:'center',reason:'left',actions:'center'};
    for(const [key,alignment] of Object.entries(alignments)){
      const head=table.locator(`th[data-column-key="${key}"]`);
      const cell=table.locator(`td[data-column-key="${key}"]`).first();
      await expect(head).toHaveCSS('text-align',alignment);await expect(cell).toHaveCSS('text-align',alignment);
      expect((await head.boundingBox())!.x).toBeCloseTo((await cell.boundingBox())!.x);
      expect((await head.boundingBox())!.width).toBeCloseTo((await cell.boundingBox())!.width);
    }
    const header=page.getByRole('region',{name:'T40 检查结果'});
    const divider=header.getByRole('separator',{name:'调整项目列宽'});
    const old=await divider.getAttribute('aria-valuenow');
    await divider.press('ArrowRight');
    await expect(divider).not.toHaveAttribute('aria-valuenow',old!);
    await header.getByRole('button',{name:'恢复默认表格布局'}).click();
    await expect(divider).toHaveAttribute('aria-valuenow',old!);
    expect(f.db.prepare('select count(*) n from drawing_numbers').get()).toEqual({n:0});
    await page.getByRole('checkbox',{name:'已核对本次占号清单'}).check();
    await page.getByRole('button',{name:'确认占号',exact:true}).click();
    await expect(page.getByText('成功 3 项',{exact:true})).toBeVisible();
    expect(f.db.prepare('select count(distinct full_code) n from drawing_numbers').get()).toEqual({n:3});
    expect(f.db.pragma('foreign_key_check')).toEqual([]);
  }finally{await f.close();}
});
