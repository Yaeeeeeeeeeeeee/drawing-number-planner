import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';

assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const appData = join(process.env.APPDATA, 'DrawingNumberPlanner');
assert.ok(!existsSync(appData), 'A clean Windows runner profile is required');
const installed = process.env.COMPREHENSIVE_INSTALLED;
const executable = join(installed, '图号规划器.exe');
const appRoot = join(installed, 'resources', 'app');
const version = JSON.parse(readFileSync(join(appRoot, 'acceptance-version.json'), 'utf8'));
assert.equal(version.revision, process.env.PLANNER_ACCEPTANCE_REVISION);
assert.equal(version.schemaVersion, 30);
assert.equal(version.bundledSample, false);

const require = createRequire(resolve('app-source/package.json'));
const { _electron, expect } = require('@playwright/test');
const evidence = resolve('installer');
const picker = spawn('pwsh.exe', ['-NoProfile', '-STA', '-File',
  resolve('scripts/verify-comprehensive-profile-dialog.ps1'), '-Mode', 'fresh',
  '-ReportPath', join(evidence, 'native-profile-picker.json')], { stdio: 'inherit' });
const picked = new Promise((done, reject) => {
  picker.on('error', reject);
  picker.on('exit', code => code === 0 ? done() : reject(new Error(`Profile picker exit ${code}`)));
});
picked.catch(() => {});
let app;
try {
  app = await _electron.launch({ executablePath: executable, timeout: 60000 });
  await picked;
  let page;
  await expect.poll(async () => {
    for (const candidate of app.windows()) {
      if (await candidate.getByRole('navigation', { name: '主导航' }).isVisible().catch(() => false)) {
        page = candidate;
        return true;
      }
    }
    return false;
  }, { timeout: 60000 }).toBe(true);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '图号库', exact: true }).click();
  await expect(page.getByRole('button', { name: '列设置', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '列设置', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '显示来源列', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '显示版本状态列', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '显示判断状态列', exact: true })).toBeChecked();
  await page.screenshot({ path: join(evidence, 'windows-drawing-column-settings.png') });
} finally {
  if (app) await app.close();
  if (picker.exitCode === null) picker.kill();
}
const profile = JSON.parse(readFileSync(join(appData, 'profile.json'), 'utf8'));
const nativeDbCheck = `
const assert=require('node:assert/strict');
const {join}=require('node:path');
const db=new (require(join(process.argv[1],'node_modules','better-sqlite3')))(process.argv[2], {readonly:true,fileMustExist:true});
try {
  assert.equal(process.platform,'win32');
  assert.equal(process.arch,'x64');
  assert.equal(db.prepare('select max(version) from schema_migrations').pluck().get(),30);
  assert.equal(db.prepare('select count(*) from pdf_files').pluck().get(),0);
  assert.equal(db.pragma('quick_check',{simple:true}),'ok');
} finally { db.close(); }
`;
execFileSync(executable, ['-e', nativeDbCheck, appRoot, join(profile.dataDir, 'planner.db')], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 30000,
});
writeFileSync(join(evidence, 'windows-native-ui.json'), JSON.stringify({
  ...version, actualInstallation: true, nativeApplicationRan: true, allCheckedColumnsPassed: true,
  freshDatabaseOnly: true,
}, null, 2));
