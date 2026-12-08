import { mkdtempSync, mkdirSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { LocalServiceController } from '../../src/main/local-service-controller';
import { openDatabase } from '../../src/db/database';
import { legacyLifecycleFixture } from '../fixtures/drawing-lifecycle-legacy';

test('shows a real baseline and specific pending reasons after legacy database upgrade', async ({page}) => {
  const dataDir = mkdtempSync(join(tmpdir(),'legacy-lifecycle-ui-'));
  const output = resolve('test-results/lifecycle-legacy');
  mkdirSync(output,{recursive:true});
  const db = openDatabase(join(dataDir,'planner.db'));
  const controller = new LocalServiceController({
    entryPath:resolve('dist/service/entry.js'),
    config:{dataDir,rendererDir:resolve('dist/renderer'),port:0,requireExistingDatabase:true},
  });
  try {
    const {scan,a,b,unknown,shared,unmapped,batch,production} = legacyLifecycleFixture(db,dataDir);
    await scan.scan();
    const {url} = await controller.start();
    await page.setViewportSize({width:1600,height:1000});
    const open = async (code: string) => {
      await page.goto(url);
      await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'图号库',exact:true}).click();
      await page.getByRole('button',{name:code,exact:true}).click();
      return page.getByRole('complementary',{name:'图号详情'});
    };
    const timeline = async (code:string,state:string,detail:string,screenshot?:string) => {
      const panel = await open(code);
      const section = panel.getByRole('heading',{name:'03 批次使用记录'}).locator('..');
      await expect(section.locator('.drawing-version-badge')).toHaveText(state);
      await expect(section.getByText(detail,{exact:true}).first()).toBeVisible();
      await section.scrollIntoViewIfNeeded();
      if (screenshot) await page.screenshot({path:join(output,screenshot),animations:'disabled'});
    };
    await timeline(unmapped,'待确认','图号的主类别或项目明细未匹配','unmapped-project.png');
    unlinkSync(join(production,'01.20260101',unmapped+'（转曲）.pdf'));
    await scan.scan();
    await timeline(a,'当前使用','建立基线','confirmed-historical-baseline.png');
    await timeline(shared,'待确认','同一业务槽位存在多个候选或颜色不一致','ambiguous-prefix.png');
    batch('02.20260202',b,unknown);
    batch('03.20260303',a,unknown);
    await scan.scan();
    await timeline(a,'当前使用','重新投入使用','historical-A-B-A.png');
  } finally {
    await controller.stop();
    db.close();
    rmSync(dataDir,{recursive:true,force:true});
  }
});
