import {expect,test} from '@playwright/test';
test('historical confirmation adapts to the available layout',async({page},testInfo)=>{
  await page.route('**/api/products/historical-candidates', route=>route.fulfill({json:{items:[
    {productCategory:'冰柜',sku:'SKU-WIDTH-CHECK',model:'ZU70SD',historicalDrawingCount:4,ambiguous:false},
  ]}}));
  await page.route(/\/api\/dictionaries\/(brand|product_size|appearance)\?/, route =>
    route.fulfill({json:{items:[{id:1,code:'01',name:'示例',status:'active'}]}}));
  await page.goto('/');
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'产品档案',exact:true}).click();
  await page.getByRole('button',{name:'识别历史产品'}).click();
  await page.getByRole('button',{name:'确认建立 ZU70SD'}).click();
  const form=page.locator('.historical-confirm-form');
  const summary=page.locator('.historical-candidate-summary');
  for(const width of [1440,800]){
    await page.setViewportSize({width,height:900});
    await page.keyboard.press("Escape");
    await expect(form.getByRole('button',{name:'确认建立产品档案'})).toBeVisible();
    await expect.poll(async()=>{const a=(await summary.boundingBox())!, b=(await form.boundingBox())!;return width===1440 ? b.x>=a.x+a.width : b.y>=a.y+a.height;}).toBe(true);
    if (width === 800) {
      const controls = [
        form.getByLabel('历史产品品牌'),
        form.getByLabel('历史产品品类尺寸'),
        form.getByLabel('历史产品默认外观'),
      ];
      const boxes = await Promise.all(controls.map(control => control.boundingBox()));
      for (let index = 1; index < boxes.length; index++) {
        expect(boxes[index]!.x).toBeCloseTo(boxes[0]!.x);
        expect(boxes[index]!.width).toBeCloseTo(boxes[0]!.width);
        expect(boxes[index]!.y).toBeGreaterThan(boxes[index - 1]!.y + boxes[index - 1]!.height);
      }
      const cancelButton = form.getByRole('button', {name:'取消', exact:true});
      const confirmButton = form.getByRole('button', {name:'确认建立产品档案', exact:true});
      const cancel = (await cancelButton.boundingBox())!;
      const confirm = (await confirmButton.boundingBox())!;
      expect(cancel.y).toBeCloseTo(confirm.y);
      expect(cancel.x).toBeCloseTo(boxes[0]!.x);
      expect(confirm.x + confirm.width).toBeCloseTo(boxes[0]!.x + boxes[0]!.width);
      expect(cancel.width).toBeCloseTo(confirm.width);
      expect(confirm.x - cancel.x - cancel.width).toBe(12);
      expect(cancel.height).toBe(boxes[0]!.height);
      expect(confirm.height).toBe(cancel.height);
      expect(cancel.y - (boxes[2]!.y + boxes[2]!.height)).toBe(12);
      const shape = (element: Element) => getComputedStyle(element).borderRadius;
      expect(await cancelButton.evaluate(shape)).toBe(await controls[0].evaluate(shape));
      expect(await confirmButton.evaluate(shape)).toBe(await cancelButton.evaluate(shape));
      await expect(confirmButton).toBeDisabled();
      await expect(confirmButton).toHaveCSS('cursor','not-allowed');
      await expect(confirmButton).toHaveCSS('background-color','rgb(238, 238, 238)');
      for (const control of controls) await control.selectOption('1');
      await expect(confirmButton).toBeEnabled();
      await expect(confirmButton).toHaveCSS('background-color','rgb(37, 37, 37)');
      await expect(confirmButton).toHaveCSS('color','rgb(255, 255, 255)');
      await expect(summary.getByRole('button', {name:'确认建立 ZU70SD'})).toBeHidden();
    }
    await page.screenshot({path:testInfo.outputPath(`historical-${width}.png`)});
  }
  await page.setViewportSize({width:360,height:740});
  await page.keyboard.press('Escape');
  const actionButtons = form.locator('.historical-confirm-actions > button');
  await expect.poll(()=>actionButtons.evaluateAll(buttons=>buttons.every(button =>
    button.clientWidth + 1 >= button.scrollWidth && button.clientHeight + 1 >= button.scrollHeight))).toBe(true);

});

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
