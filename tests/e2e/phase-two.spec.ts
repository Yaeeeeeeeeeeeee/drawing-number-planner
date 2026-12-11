import { expect, test, type APIRequestContext } from '@playwright/test';

const headers = { origin: 'http://127.0.0.1:5173', 'x-planner-token': 'phase-one-development' };

async function createDictionary(request: APIRequestContext, type: string, code: string, name: string, parentId?: number) {
  const listed = await request.get(`/api/dictionaries/${type}?includeInactive=false`);
  const existing = (await listed.json()).items.find((item: { code: string; parentId?: number | null }) =>
    item.code === code && (parentId === undefined || item.parentId === parentId));
  if (existing) return existing.id as number;
  const response = await request.post(`/api/dictionaries/${type}`, { headers, data: { code, name, ...(parentId ? { parentId } : {}) } });
  expect(response.ok()).toBeTruthy(); return (await response.json()).id as number;
}

test('Phase 2 previews and atomically reserves a real batch', async ({ page, request }) => {
  const brandId = await createDictionary(request, 'brand', '12', 'PHASE2');
  const sizeId = await createDictionary(request, 'product_size', '0404', 'ZC200冰柜');
  const appearanceId = await createDictionary(request, 'appearance', '01', '一号外观');
  const colorId = await createDictionary(request, 'color', '0', '白色');
  const mainId = await createDictionary(request, 'main_category', '04', '印刷件类');
  const itemId = await createDictionary(request, 'project_item', '05', '顶部贴纸', mainId);
  const productResponse = await request.post('/api/products', { headers, data: {
    sku: 'PHASE2-ZC200', brandId, productSizeId: sizeId, defaultAppearanceId: appearanceId, model: 'ZC200', productCategory: '冰柜',
  } });
  expect(productResponse.ok()).toBeTruthy();
  const productId=(await productResponse.json()).id as number;

  const draft = await request.get('/api/planning/drafts/unified');
  expect(draft.ok()).toBeTruthy();
  const cleared = await request.delete('/api/planning/drafts/unified', { headers, data: { expectedRevision: (await draft.json()).revision } });
  expect(cleared.ok()).toBeTruthy();
  await page.goto('/');
  await page.getByRole('button', { name: /图号规划/ }).click();
  await page.getByLabel('产品类别', { exact: true }).selectOption('冰柜');
  await page.getByRole('group',{name:'产品型号',exact:true}).locator(`input[type=checkbox][value="${productId}"]`).check();
  await page.getByLabel('第 1 行主类别').selectOption(String(mainId));
  await page.getByLabel('第 1 行项目明细').selectOption(String(itemId));
  await page.getByLabel('第 1 行颜色').selectOption(String(colorId));
  await page.getByRole('button', { name: '添加项目' }).click();
  await page.getByLabel('第 2 行主类别').selectOption(String(mainId));
  await page.getByLabel('第 2 行项目明细').selectOption(String(itemId));
  await page.getByLabel('第 2 行颜色').selectOption(String(colorId));
  await page.getByRole('button', { name: '下一步' }).click();

  await expect(page.getByRole('cell',{name:'12.0404.010.0405001',exact:true})).toBeVisible();
  await expect(page.getByRole('cell',{name:'12.0404.010.0405002',exact:true})).toBeVisible();
  await page.getByRole('checkbox',{name:'已核对本次占号清单'}).check();
  await page.getByRole('button', { name: '确认占号' }).click();
  await expect(page.getByText('成功 2 项',{exact:true})).toBeVisible();

  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '图号库', exact: true }).click();
  await page.getByLabel('关键词', { exact: true }).fill('ZC200');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(page.getByText('2 个图号', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '12.0404.010.0405001', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '12.0404.010.0405002', exact: true })).toBeVisible();
});
