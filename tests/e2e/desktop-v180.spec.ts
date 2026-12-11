import { expect, test } from '@playwright/test';

const viewports = [
  { label: 'wide', width: 1600, height: 1000 },
  { label: 'medium', width: 1280, height: 950 },
  { label: 'narrow', width: 800, height: 900 },
];

test('BOM editor keeps the confirmed sections, attachments and save controls at three widths', async ({ page }, info) => {
  await page.goto('/?mock=bom&bom-scenario=normal');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: 'BOM 管理', exact: true }).click();
  const card = page.getByRole('article', { name: 'BOM 项目 1', exact: true });
  await expect(card).toBeVisible();
  await expect(page.getByText('维护产品包材及物料变更信息')).toBeVisible();
  const sections = card.locator('.bom-editor-section h4');
  await expect(sections).toHaveText(['核心标识', '规格属性', '图片与变更信息']);
  const summary = card.locator('summary');
  const material = card.getByRole('textbox', { name: '第 1 行材质' });
  await material.fill('隔离验收样本');
  await summary.click();
  await expect(material).toBeHidden();
  await summary.click();
  await expect(material).toHaveValue('隔离验收样本');
  for (const { label, width, height } of viewports) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press('Escape');
    const fields = card.locator('.bom-attachment-control');
    await expect(fields).toHaveCount(2);
    await expect.poll(async () => {
      const left = (await fields.nth(0).boundingBox())!;
      const right = (await fields.nth(1).boundingBox())!;
      return width > 800 ? right.x >= left.x + left.width : right.x >= left.x && right.width > 0;
    }).toBe(true);
    await expect(page.getByText('项目管理', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '保存当前 BOM', exact: true })).toBeVisible();
    await page.getByRole('heading', { name: 'BOM 管理', exact: true }).evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: info.outputPath(`bom-${label}.png`) });
    await card.getByRole('heading', { name: '图片与变更信息' }).evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: info.outputPath(`bom-images-${label}.png`) });
    await page.getByText('项目管理', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`bom-actions-${label}.png`) });
  }
});

test('outbound workbench keeps all four steps and puts address controls beside the draft at three widths', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '外发资料', exact: true }).click();
  await expect(page.locator('.outbound-workflow h2')).toHaveText(['01 选择外发范围', '02 外发文件清单', '03 生成外发结果', '04 邮件草稿']);
  await page.getByText('编辑邮件草稿', { exact: true }).click();
  const composer = page.getByRole('region', { name: '邮件草稿内容' });
  const settings = page.getByRole('region', { name: '邮件生成设置' });
  await composer.getByRole('textbox', { name: '收件人文本' }).fill('recipient@example.invalid');
  await composer.getByRole('textbox', { name: '抄送文本' }).fill('copy@example.invalid');
  await composer.getByRole('textbox', { name: '主题' }).fill('隔离验收邮件草稿');
  await composer.getByRole('textbox', { name: '正文' }).fill('本次变更说明');
  for (const { label, width, height } of viewports) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press('Escape');
    await expect.poll(async () => {
      const left = (await settings.boundingBox())!;
      const right = (await composer.boundingBox())!;
      return width > 900 ? right.x >= left.x + left.width : right.y >= left.y + left.height;
    }).toBe(true);
    await expect(composer.getByRole('button', { name: '复制收件人' })).toBeVisible();
    await expect(composer.getByRole('button', { name: '复制抄送' })).toBeVisible();
    await expect(composer.getByRole('button', { name: '生成邮件内容' })).toBeVisible();
    await expect(composer.getByRole('button', { name: '保存草稿' })).toBeVisible();
    await page.getByRole('heading', { name: '外发资料', exact: true }).evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: info.outputPath(`outbound-${label}.png`) });
    await composer.getByRole('heading', { name: '草稿内容', exact: true }).evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: info.outputPath(`outbound-mail-${label}.png`) });
  }
});
