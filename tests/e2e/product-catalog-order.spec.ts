import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { openDatabase } from '../../src/db/database';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { ProductService } from '../../src/core/products/product-service';

test('PDF navigation saves category and model order shared across modules', async ({page}) => {
  const db = openDatabase(join(process.env.PHASE4_E2E_DATA_DIR!, 'planner.db'));
  try {
    const dictionary = new DictionaryService(db);
    const brandId = dictionary.create({type:'brand',code:'98',name:'ORDER BRAND'}).id;
    const productSizeId = dictionary.create({type:'product_size',code:'9875',name:'ORDER SIZE'}).id;
    const service = new ProductService(db);
    for (const [model, productCategory] of [['ORDER-A','ORDER FIRST'],['ORDER-B','ORDER FIRST'],['ORDER-C','ORDER SECOND']]) {
      service.create({brandId,productSizeId,model,productCategory,sku:model});
    }
  } finally { db.close(); }

  await page.setViewportSize({width:1600,height:950});
  await page.goto('/');
  const appNavigation = page.getByRole('navigation',{name:'主导航'});
  await appNavigation.getByRole('button',{name:'PDF 文件中心',exact:true}).click();
  const tree = page.getByRole('navigation',{name:'资料导航'});
  const category = tree.getByRole('button',{name:'调整排序 ORDER SECOND',exact:true});
  await expect(category).toBeVisible();
  const from = (await category.boundingBox())!;
  const target = tree.getByRole('button',{name:'调整排序 ORDER FIRST',exact:true});
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.down();
  await page.mouse.move(to.x+to.width/2,to.y+2,{steps:6});
  await page.mouse.up();
  const groupRows = tree.locator('[data-order-scope="categories"][data-order-key^="ORDER"]');
  await expect.poll(()=>groupRows.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-order-key'))))
    .toEqual(['ORDER SECOND','ORDER FIRST']);

  const model = tree.getByRole('button',{name:/^调整排序 ORDER-B/});
  await model.press('ArrowUp');
  const modelRows = tree.locator('[data-order-scope="models:ORDER FIRST"]');
  await expect(modelRows.first()).toContainText('ORDER-B');

  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const handleA = (await tree.getByRole('button',{name:/^调整排序 ORDER-A/}).boundingBox())!;
  const handleB = (await model.boundingBox())!;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:handleA.x+handleA.width/2,y:handleA.y+handleA.height/2}]});
  await page.waitForTimeout(350);
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:handleB.x+handleB.width/2,y:handleB.y+2}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(modelRows.first()).toContainText('ORDER-A');
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await tree.getByRole('button',{name:/^调整排序 ORDER-A/}).press('ArrowDown');
  await expect(modelRows.first()).toContainText('ORDER-B');

  await page.reload();
  await appNavigation.getByRole('button',{name:'PDF 文件中心',exact:true}).click();
  await expect(modelRows.first()).toContainText('ORDER-B');
  await appNavigation.getByRole('button',{name:/图号规划/}).click();
  await page.getByRole('navigation',{name:'规划步骤'}).getByRole('button',{name:'产品与项目',exact:true}).click();
  const choices = page.getByRole('region',{name:'产品资料',exact:true});
  await expect(choices.locator('summary').first()).toHaveText('ORDER SECOND');
  await expect(choices.getByRole('checkbox').nth(1)).toHaveAccessibleName(/ORDER-B/);
  await appNavigation.getByRole('button',{name:'图号库',exact:true}).click();
  const drawings = page.getByRole('navigation',{name:'图号导航'});
  await expect(drawings.getByRole('button',{name:'分类 ORDER SECOND',exact:true})).toBeVisible();
  await expect(drawings.locator('.pdf-nav-category').first()).toContainText('ORDER SECOND');
  await appNavigation.getByRole('button',{name:'产品档案',exact:true}).click();
  const table = page.locator('.products-page-host:visible .table-wrap');
  await expect(table.locator('tbody tr').nth(0)).toContainText('ORDER-C');
  await expect(table.locator('tbody tr').nth(1)).toContainText('ORDER-B');
});
