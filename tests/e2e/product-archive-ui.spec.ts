import { expect, test, type Locator, type Page } from '@playwright/test';
import { join } from 'node:path';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { ProductService } from '../../src/core/products/product-service';
import { openDatabase } from '../../src/db/database';

function database() {
  return openDatabase(join(process.env.PHASE4_E2E_DATA_DIR!, 'planner.db'));
}

async function openArchive(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '产品档案', exact: true }).click();
}

async function resize(page: Page, handle: Locator, delta: number) {
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta, y, { steps: 5 });
  await page.mouse.up();
}

test('historical drawer uses registered candidates and the existing confirmation and product creation endpoints', async ({ page }, testInfo) => {
  const db = database();
  const dictionary = new DictionaryService(db);
  const brand = dictionary.create({ type: 'brand', code: '95', name: '验收品牌' });
  const size = dictionary.create({ type: 'product_size', code: '9577', name: '验收规格' });
  const appearance = dictionary.create({ type: 'appearance', code: '95', name: '验收外观' });
  const insert = db.prepare(`insert into historical_drawing_numbers
    (full_code, brand_code, product_size_code, appearance_code, color_code, main_category_code,
     project_item_code, sequence, detected_sku, detected_model, detected_product_category, first_seen_at, last_seen_at)
    values (?, '95', '9577', '95', '0', '04', '01', ?, ?, ?, '冰柜', '2026-12-09', '2026-12-09')`);
  for (const [index, [sku, model]] of [
    ['PA-Z-ONE', '验收待确认甲'], ['PA-Z-ONE', '验收待确认甲'], ['PA-Z-TWO', '验收待确认乙'],
    ['PA-A-DUP', '验收歧义甲'], ['PA-A-DUP', '验收歧义乙'],
  ].entries()) insert.run(`95.9577.950.0401${String(index + 1).padStart(3, '0')}`, index + 1, sku, model);
  db.close();

  await openArchive(page);
  const entry = page.getByRole('button', { name: /^识别历史产品/ });
  await expect(entry.locator('.historical-products-count')).toHaveText('4');
  const filters = page.locator('.products-integrated .filter-bar');
  const initialTop = (await filters.boundingBox())!.y;
  await entry.click();
  const modal = page.getByRole('dialog', { name: '识别历史产品', exact: true });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('button', { name: '全部（4）' })).toBeVisible();
  await expect(modal.getByRole('button', { name: '待确认（2）' })).toBeVisible();
  await expect(modal.getByRole('button', { name: '有歧义（2）' })).toBeVisible();
  await expect(modal.locator('article').first()).toContainText('PA-Z-ONE');
  expect(Math.abs((await filters.boundingBox())!.y - initialTop)).toBeLessThan(1);
  await expect.poll(async () => (await modal.boundingBox())!.width).toBe(680);
  await page.screenshot({ path: testInfo.outputPath('drawer-all.png'), animations: 'disabled' });
  await page.mouse.click(100, 450);
  await expect(modal).toBeHidden();
  await expect(entry).toBeFocused();

  await entry.click();
  await modal.getByRole('button', { name: '待确认（2）' }).click();
  await expect(modal.locator('article')).toHaveCount(2);
  await modal.getByRole('button', { name: '2 个历史图号' }).click();
  await expect(modal.getByText(/暂无原始目录路径和图号明细/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pending-evidence-availability.png'), animations: 'disabled' });
  await modal.getByRole('button', { name: '确认建立 验收待确认甲' }).click();
  await expect(modal.getByText(/暂无原始目录路径和图号明细/)).toBeVisible();
  const submit = modal.getByRole('button', { name: '确认建立产品档案' });
  await expect(submit).toBeDisabled();
  await modal.getByLabel('历史产品品牌').selectOption(String(brand.id));
  await modal.getByLabel('记住上次所选品牌').check();
  await modal.getByRole('button', { name: '确认建立 验收待确认乙' }).click();
  await expect(modal.getByRole('form')).toHaveCount(1);
  await expect(modal.getByText(/暂无原始目录路径和图号明细/)).toBeHidden();
  await expect(modal.getByLabel('历史产品品牌')).toHaveValue(String(brand.id));
  await modal.getByRole('button', { name: '确认建立 验收待确认甲' }).click();
  await modal.getByLabel('历史产品品类尺寸').selectOption(String(size.id));
  await modal.getByLabel('历史产品默认外观').selectOption(String(appearance.id));
  await expect(submit).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('accordion-confirm.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 790 });
  await expect.poll(async () => (await modal.boundingBox())!.width).toBe(390);
  await expect(submit).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('drawer-narrow.png'), animations: 'disabled' });
  const confirmed = page.waitForResponse(res => res.url().endsWith('/historical-candidates/confirm') && res.request().method() === 'POST');
  await submit.click();
  expect((await confirmed).status()).toBe(201);
  await expect(modal.getByRole('button', { name: '待确认（1）' })).toBeVisible();
  await expect(modal.getByRole('status').filter({ hasText: '已建立 验收待确认甲，关联 2 个历史图号。' })).toBeVisible();
  await modal.getByRole('button', { name: '关闭识别历史产品' }).click();
  await page.setViewportSize({ width: 1500, height: 1000 });
  await expect(entry.locator('.historical-products-count')).toHaveText('3');
  await expect(page.locator('.products-integrated tr[data-highlighted]')).toContainText('PA-Z-ONE');

  await entry.click();
  await modal.getByRole('button', { name: '有歧义（2）' }).click();
  await expect(modal.getByText('同一 SKU 对应多个历史目录。')).toHaveCount(2);
  await modal.getByRole('button', { name: '1 个历史图号' }).first().click();
  await expect(modal.getByText(/暂无原始目录路径和图号明细/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ambiguous.png'), animations: 'disabled' });
  await modal.getByRole('button', { name: '手动建档' }).first().click();
  await expect(modal).toBeHidden();
  const editor = page.getByRole('dialog', { name: '新建产品' });
  await expect(editor.getByLabel('SKU')).toHaveValue('PA-A-DUP');
  await expect(editor.getByLabel('产品类别', { exact: true })).toHaveValue('冰柜');
  await expect(editor.getByLabel('型号', { exact: true })).toHaveValue('');
  await editor.getByLabel('型号', { exact: true }).fill('验收手动产品');
  await editor.getByLabel('品牌', { exact: true }).selectOption(String(brand.id));
  await editor.getByLabel('品类尺寸', { exact: true }).selectOption(String(size.id));
  await page.screenshot({ path: testInfo.outputPath('manual-existing-product-editor.png'), animations: 'disabled' });
  const created = page.waitForResponse(res => res.url().endsWith('/api/products') && res.request().method() === 'POST');
  await editor.getByRole('button', { name: '保存产品' }).click();
  expect((await created).status()).toBe(201);
  await expect(page.getByRole('button', { name: '编辑 验收手动产品' })).toBeVisible();
  // Manual creation leaves unresolved historical ownership intact.
  await expect(entry.locator('.historical-products-count')).toHaveText('3');
  await entry.click();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  const verified = database();
  try {
    expect(verified.prepare('select count(*) from historical_drawing_numbers where detected_sku = ? and product_id is not null').pluck().get('PA-Z-ONE')).toBe(2);
    expect(verified.prepare('select count(*) from historical_drawing_numbers where detected_sku = ? and product_id is null').pluck().get('PA-A-DUP')).toBe(2);
  } finally { verified.close(); }
});

test('product and purpose tables resize in place, share preferences and reset together', async ({ page }, testInfo) => {
  const db = database();
  try {
    const dictionary = new DictionaryService(db);
    const brand = dictionary.create({ type: 'brand', code: '96', name: '布局验收' });
    const size = dictionary.create({ type: 'product_size', code: '9666', name: '布局规格' });
    const products = new ProductService(db);
    for (const [model, sku] of [['PA-LAYOUT-A', 'A'], ['PA-LAYOUT-B', 'B-SKU-LONG-EXAMPLE'], ['PA-LAYOUT-C', 'C-MEDIUM']]) {
      products.create({ sku, model, brandId: brand.id, productSizeId: size.id, productCategory: '布局验收品类' });
    }
  } finally { db.close(); }
  await openArchive(page);
  const archive = page.locator('.products-page-host:visible .products-integrated');
  await archive.getByLabel('搜索产品').fill('PA-LAYOUT-');
  await archive.getByRole('button', { name: '筛选', exact: true }).click();
  await expect(archive.getByRole('button', { name: /展开 PA-LAYOUT-/ })).toHaveCount(3);

  const tableBox = archive.locator(':scope > .table-wrap');
  const parentTable = tableBox.locator(':scope > table');
  const subTables = parentTable.locator('.qr-manual-subtable table');
  const reset = archive.locator('.product-layout-reset');
  const entry = archive.locator('.historical-products-trigger');
  await expect(reset).toBeHidden();
  const beforeTop = (await tableBox.boundingBox())!.y;
  const beforeEntry = (await entry.boundingBox())!;
  await expect(parentTable.locator('caption')).toHaveCount(0);
  const headerY = (await parentTable.locator(':scope > thead').boundingBox())!.y;
  expect(headerY - beforeTop).toBeLessThan(3);
  const skuButtons = archive.locator('.product-sku-expand');
  const skuPositions = () => skuButtons.evaluateAll(buttons => buttons.map(button => [
    button.querySelector('svg')!.getBoundingClientRect().x, button.querySelector('strong')!.getBoundingClientRect().x,
  ]));
  const initialPositions = await skuPositions();
  expect(initialPositions).toHaveLength(3);
  expect(initialPositions.every(pair => pair[0] === initialPositions[0][0] && pair[1] === initialPositions[0][1])).toBe(true);
  await archive.getByRole('button', { name: '展开 PA-LAYOUT-A 的二维码用途' }).click();
  await archive.getByRole('button', { name: '展开 PA-LAYOUT-B 的二维码用途' }).click();
  await expect(subTables).toHaveCount(2);
  expect(await skuPositions()).toEqual(initialPositions);
  await expect(subTables.locator('caption')).toHaveCount(0);
  await expect(subTables.first().getByRole('columnheader')).toHaveCount(5);
  await expect(archive.getByRole('button', { name: '恢复默认表格布局' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('default-layout-and-sku.png'), animations: 'disabled' });

  const mainHandle = parentTable.locator(':scope > thead').getByRole('separator', { name: '调整SKU列宽' });
  const subHandle = (index: number) => subTables.nth(index).getByRole('separator', { name: '调整关联文件列宽' });
  const width = async (handle: Locator) => Number(await handle.getAttribute('aria-valuenow'));
  const original = [await width(mainHandle), await width(subHandle(0))];
  await resize(page, mainHandle, 34);
  await expect(reset).toBeVisible();
  await expect.poll(() => width(mainHandle)).toBeGreaterThan(original[0]);
  await resize(page, subHandle(0), 56);
  await expect.poll(() => width(subHandle(1))).toBeGreaterThan(original[1]);
  await expect.poll(async () => Math.abs(await width(subHandle(0)) - await width(subHandle(1)))).toBeLessThan(0.5);
  await archive.getByRole('button', { name: '展开 PA-LAYOUT-C 的二维码用途' }).click();
  await expect(subTables).toHaveCount(3);
  await expect.poll(async () => Math.abs(await width(subHandle(0)) - await width(subHandle(2)))).toBeLessThan(0.5);
  expect((await tableBox.boundingBox())!.y).toBeCloseTo(beforeTop);
  expect(await entry.boundingBox()).toEqual(beforeEntry);
  await page.screenshot({ path: testInfo.outputPath('linked-widths-before-reset.png'), animations: 'disabled' });
  await reset.click();
  await expect(reset).toBeHidden();
  await expect.poll(async () => [await width(mainHandle), await width(subHandle(0)), await width(subHandle(1)), await width(subHandle(2))])
    .toEqual([original[0], original[1], original[1], original[1]]);
  expect(await entry.boundingBox()).toEqual(beforeEntry);
  expect((await tableBox.boundingBox())!.y).toBeCloseTo(beforeTop);
  await page.screenshot({ path: testInfo.outputPath('linked-widths-after-reset.png'), animations: 'disabled' });
  for (const windowWidth of [1200, 800]) {
    await page.setViewportSize({ width: windowWidth, height: 960 });
    if (windowWidth === 800) {
      const navigation = page.getByRole('dialog', { name: '工作导航' });
      await expect(navigation).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(navigation).toBeHidden();
    }
    await expect.poll(async () => Math.abs(await width(subHandle(0)) - await width(subHandle(2)))).toBeLessThan(0.5);
    await expect(tableBox).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`archive-${windowWidth}.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1500, height: 1000 });
  await archive.getByRole('button', { name: '收起 PA-LAYOUT-A 的二维码用途' }).click();
  await expect(subTables).toHaveCount(2);
  await archive.getByRole('button', { name: '编辑 PA-LAYOUT-A' }).click();
  const editor = page.getByRole('dialog', { name: '编辑产品 · PA-LAYOUT-A' });
  await expect(editor.getByLabel('SKU')).toHaveValue('A');
  await editor.getByLabel('SKU').fill('PA-LAYOUT-A-UPDATED');
  await editor.getByRole('button', { name: '保存修改' }).click();
  await expect(editor).toBeHidden();
  await expect(archive.locator('.product-sku-expand').filter({ hasText: 'PA-LAYOUT-A-UPDATED' })).toBeVisible();
});
