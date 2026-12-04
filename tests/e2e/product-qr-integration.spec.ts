import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { openDatabase } from '../../src/db/database';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { ProductService } from '../../src/core/products/product-service';
import { QrService } from '../../src/core/qr/qr-service';

test('manages QR purposes and details inside the product archive', async ({page}, testInfo) => {
  const db=openDatabase(join(process.env.PHASE4_E2E_DATA_DIR!, 'planner.db'));
  try {
    const dictionary=new DictionaryService(db);
    const brandId=dictionary.create({type:'brand',code:'97',name:'QR Brand'}).id;
    const productSizeId=dictionary.create({type:'product_size',code:'9771',name:'QR Size'}).id;
    const product=new ProductService(db).create({brandId,productSizeId,sku:'QR-ARCHIVE',model:'QR-MODEL',productCategory:'冰柜'});
    const purpose=db.prepare("select id from qr_purposes where key='user_manual'").get() as {id:number};
    new QrService(db).create({productId:product.id,purposeId:purpose.id,name:'说明书验收',status:'inactive',targetUrl:'https://qrs.ly/product-test'});
  } finally {db.close();}
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const sidebar=page.getByRole('navigation',{name:'主导航'});
  await expect(sidebar.getByRole('button',{name:'二维码管理',exact:true})).toHaveCount(0);
  await sidebar.getByRole('button',{name:'产品档案',exact:true}).click();
  const search=page.getByRole('textbox',{name:'搜索产品'});
  await search.fill('QR-ARCHIVE');
  await page.getByRole('button',{name:'筛选',exact:true}).click();
  const toggle=page.getByRole('button',{name:'展开 QR-MODEL 的二维码用途'});
  await toggle.click();
  const purposes=page.locator('.qr-manual-subtable');
  await expect(purposes.getByRole('columnheader',{name:'二维码状态',exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('products-qr-expanded.png')});
  await purposes.getByRole('button',{name:'查看 说明书验收',exact:true}).click();
  const drawer=page.getByRole('dialog',{name:'说明书验收',exact:true});
  await expect(drawer.getByRole('button',{name:'保存二维码信息',exact:true})).toBeVisible();
  await expect.poll(async ()=>{const box=await drawer.boundingBox();return box && Math.round(box.x+box.width);}).toBe(1440);
  await page.screenshot({path:testInfo.outputPath('products-qr-drawer.png')});
  await drawer.getByRole('button',{name:'返回列表',exact:true}).click();
  await expect(search).toHaveValue('QR-ARCHIVE');
  await expect(purposes).toBeVisible();
  await page.getByRole('combobox',{name:'筛选二维码状态'}).selectOption('active');
  await page.getByRole('button',{name:'筛选',exact:true}).click();
  await expect(page.getByRole('heading',{name:'没有符合筛选条件的产品'})).toBeVisible();
  await page.getByRole('button',{name:'重置',exact:true}).click();
  await expect(search).toHaveValue('');
  await expect(purposes).toBeVisible();
});
