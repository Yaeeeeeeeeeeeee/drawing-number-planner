// Copied into the pinned application checkout after packaging. All fixture rows live on the disposable Windows runner.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {_electron, expect, type Page} from '@playwright/test';
import {openDatabase} from './src/db/database.js';
import {legacyLifecycleFixture} from './tests/fixtures/drawing-lifecycle-legacy.js';

assert.equal(process.platform,'win32');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.ok(!existsSync(join(process.env.APPDATA!,'DrawingNumberPlanner')), 'Require a fresh runner profile');
const data = mkdtempSync(join(process.env.RUNNER_TEMP!, 'planner-lifecycle-'));
const file = join(data,'planner.db');
const out = resolve('../installer');
const db = openDatabase(file);
const fixture = legacyLifecycleFixture(db,data);
fixture.batch('02.20260202',fixture.b,fixture.unknown);
fixture.batch('03.20260303',fixture.a,fixture.unknown);
// Recreate the pre-upgrade schema of this synthetic DB; leave every business table intact.
for(const name of db.prepare("select name from sqlite_master where type='table' and name like 'drawing_lifecycle_%'").pluck().all()) {
  assert.match(String(name),/^drawing_lifecycle_[a-z_]+$/);
  db.exec('drop table '+name);
}
db.prepare('delete from schema_migrations where version=28').run();
assert.equal(db.prepare('select max(version) from schema_migrations').pluck().get(),27);
db.close();
const picker = spawn('pwsh.exe',['-NoProfile','-STA','-File',resolve('scripts/verify-comprehensive-profile-dialog.ps1'),'-Mode','existing','-DatabasePath',file,'-ReportPath',join(out,'native-picker.json')],{stdio:'inherit'});
const picked = new Promise<void>((ok,fail)=>{picker.on('error',fail);picker.on('exit',code=>code===0?ok():fail(Error('Profile selection failed: '+code)));});
picked.catch(()=>{});
const app = await _electron.launch({executablePath:join(process.env.INSTALLED_PLANNER!,'图号规划器.exe'),timeout:60000});
try {
  await picked;
  let page:Page|undefined;
  await expect.poll(async()=>{
    for(const window of app.windows()) if(await window.getByRole('navigation',{name:'主导航'}).isVisible().catch(()=>false)){page=window;return true;}
    return false;
  },{timeout:60000}).toBe(true);
  const profile=JSON.parse(readFileSync(join(process.env.APPDATA!,'DrawingNumberPlanner','profile.json'),'utf8'));
  assert.equal(resolve(profile.dataDir),resolve(data));
  const nav=page!.getByRole('navigation',{name:'主导航'});
  await nav.getByRole('button',{name:'PDF 文件中心',exact:true}).click();
  await page!.getByRole('button',{name:'扫描资料库',exact:true}).click();
  const details=page!.getByRole('button',{name:'详细信息',exact:true});
  if(await details.getAttribute('aria-expanded')!=='true') await details.click();
  await page!.getByText(/生命周期扫描诊断/).click({timeout:60000});
  await page!.screenshot({path:join(out,'native-scan.png')});
  if (!await nav.isVisible()) await page!.getByRole('button',{name:'展开导航',exact:true}).click();
  await nav.getByRole('button',{name:'图号库',exact:true}).click();
  await page!.getByRole('button',{name:fixture.a,exact:true}).click();
  await expect(page!.getByText('重新投入使用',{exact:true})).toBeVisible();
  await page!.screenshot({path:join(out,'native-timeline.png')});
  const observed=openDatabase(file);
  try {
    const schema=observed.prepare('select max(version) from schema_migrations').pluck().get();
    const events=observed.prepare("select kind from drawing_lifecycle_events where origin='historical' and record_id=? order by id").pluck().all(fixture.aId);
    assert.equal(schema,28);assert.deepEqual(events,['baseline','replaced','restored']);
    assert.deepEqual(observed.prepare('select * from bom_items order by id').all(),fixture.bomBefore);
    assert.equal(observed.pragma('integrity_check',{simple:true}),'ok');
    writeFileSync(join(out,'native-lifecycle.json'),JSON.stringify({revision:process.env.PLANNER_ACCEPTANCE_REVISION,from:27,to:schema,events,bomPreserved:true},null,2));
  } finally {observed.close();}
} finally {await app.close();if(picker.exitCode===null)picker.kill();}
