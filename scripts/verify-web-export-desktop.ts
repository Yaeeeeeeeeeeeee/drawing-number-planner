// Isolated Electron acceptance. The OS Save dialog is replaced only by a test selection.
import { _electron, expect } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase } from '../src/db/database.js';
import { migrateDatabase } from '../src/db/migrations.js';
import { webExportName } from '../src/core/web-export/web-export-types.js';
import { populateWebExportFixture } from '../tests/fixtures/web-export.js';

const executablePath = process.env.D04_ELECTRON;
const evidence = process.env.D04_EVIDENCE_DIR;
if (!executablePath || !evidence) throw new Error('D04_ELECTRON and D04_EVIDENCE_DIR are required');
const root = mkdtempSync(join(tmpdir(), 'drawing-planner-d04-ui-'));
const data = join(root, 'database');
mkdirSync(data);
const output = resolve(evidence);
mkdirSync(output, { recursive: true });
const destination = join(output, webExportName());
const database = openDatabase(join(data, 'planner.db'));
try {
  migrateDatabase(database, { databaseExists: false, createBackup() {} });
  const { workspaceRoot } = populateWebExportFixture(database, root, { large: true });
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ workspaceRoot }));
} finally { database.close(); }
const entry = join(root, 'test-entry.cjs');
const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
writeFileSync(join(root, 'package.json'), JSON.stringify({name: 'drawing-number-planner', version, main: 'test-entry.cjs'}));
writeFileSync(entry, `
  const { app, dialog, shell } = require('electron');
  const fs = require('node:fs');
  app.setAppPath(${JSON.stringify(resolve('.'))});
  app.setPath('userData', ${JSON.stringify(data)});
  let pick = 0;
  dialog.showSaveDialog = async (_, options) => {
    if (!options.defaultPath.endsWith('.zip')) throw new Error('Invalid native save options');
    if (++pick === 1) return { canceled: true, filePath: '' };
    return { canceled: false, filePath: ${JSON.stringify(destination)} };
  };
  shell.showItemInFolder = path => fs.writeFileSync(${JSON.stringify(join(root, 'show.txt'))}, path);
  import(${JSON.stringify(pathToFileURL(resolve('dist/main/index.js')).href)});
`);
let app: Awaited<ReturnType<typeof _electron.launch>> | undefined;
try {
  app = await _electron.launch({ executablePath, args: ['--no-sandbox', root],
    env: { ...process.env, XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache') } });
  const page = await app.firstWindow();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '导出 Web 试用数据包' }).click({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: '导出 Web 试用数据包' })).toBeVisible();
  await page.screenshot({ path: join(output, '01-export-entry.png') });
  const start = page.getByRole('button', { name: '选择位置并导出' });
  await start.click();
  await expect(page.getByText('已取消保存位置选择。')).toBeVisible();
  await start.click();
  if (await page.getByRole('region', { name: '导出进度' }).isVisible()) {
    await page.screenshot({ path: join(output, '03-export-progress.png') });
  }
  await expect(page.getByRole('region', { name: '导出结果' }).getByText('数据包已生成', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('30 / 71', { exact: true })).toBeVisible();
  await expect(page.getByText('4 / 0', { exact: true })).toBeVisible();
  await expect(page.getByText(destination, { exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, '02-export-result.png') });
  await page.getByRole('button', { name: '打开所在目录' }).click();
  await expect.poll(() => app!.evaluate(async (_electron, file) => {
    const fs = await import('node:fs/promises');
    return fs.readFile(file, 'utf8').catch(() => '');
  }, join(root, 'show.txt'))).toBe(destination);
  console.log(JSON.stringify({ result: 'passed', platform: process.platform, zip: basename(destination),
    nativeApplication: true, saveDialogSelection: 'test-controlled', showInDirectory: 'test-spy' }));
} finally {
  await app?.close();
  rmSync(root, { recursive: true, force: true });
}
