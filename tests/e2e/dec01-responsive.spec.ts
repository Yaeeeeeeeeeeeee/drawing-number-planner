import {expect,test} from '@playwright/test';
test('planning shows a responsive selector alongside product configuration',async({page},testInfo)=>{
  const product={id:1,sku:'SKU-LONG-WIDTH-CHECK',model:'ZC100（WB55）',productCategory:'冰柜',brandName:'SAMKYO',brandId:1,productSizeId:1,productSizeName:'冰柜 ZC100',status:'active',defaultAppearanceId:1};
  await page.route(/\/api\/products(?:\?|$)/,route=>route.fulfill({json:{items:[product,{...product,id:2,sku:'SKU-2',model:'ZC100'}]}}));
  await page.route('**/api/planning/drafts/unified', route=>route.request().method()==='GET'
    ? route.fulfill({json:{draft:null,revision:0}})
    : route.fulfill({json:{draft:{revision:1}}}));
  await page.goto('/');
  const selector=page.getByRole('region',{name:'产品资料',exact:true});
  const config=page.getByRole('region',{name:'项目选择',exact:true});
  await selector.getByRole('checkbox',{name:/WB55/}).check();
  await expect(selector.getByRole('region',{name:'产品档案信息'}).getByText('SKU-LONG-WIDTH-CHECK')).toBeVisible();
  for(const width of [1440,1280,800]){
    await page.setViewportSize({width,height:900});
    await page.keyboard.press("Escape");
    await expect.poll(async()=>{const a=(await selector.boundingBox())!, b=(await config.boundingBox())!;return width>=1280 ? b.x>=a.x+a.width : b.y>=a.y+a.height;}).toBe(true);
    await page.screenshot({path:testInfo.outputPath(`planning-${width}.png`)});
  }
  await page.setViewportSize({width:1440,height:900});
  await selector.getByRole('checkbox',{name:/SKU-2/}).check();
  await expect(selector.getByRole('status')).toHaveText('已选 2 个型号');
});
