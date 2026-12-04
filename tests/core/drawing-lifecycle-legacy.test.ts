// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../../src/db/database';
import { legacyLifecycleFixture } from '../fixtures/drawing-lifecycle-legacy';

it('recovers a confirmed historical slot after Schema 27 upgrade without guessing a different slot', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'legacy-drawing-baseline-'));
  const db = openDatabase(join(directory, 'test.db'));
  try {
    const {upgraded,a,b,unknown,sameSlot,productId,project,aId,bId,unknownId,sharedId,unmappedId,
      scan,lifecycle,status,production,productPath,batch,preserved,bomBefore} = legacyLifecycleFixture(db,directory);
    expect(upgraded).toEqual({from:27,to:28});
    await scan.scan();
    expect(db.prepare("select count(*) from pdf_files where match_status='matched'").pluck().get()).toBe(4);
    expect(lifecycle.read('historical',aId)).toMatchObject({state:'current',latest:{kind:'baseline',batchName:'01.20260101'}});
    expect(lifecycle.read('historical',unknownId)).toMatchObject({state:'pending',pendingReason:'历史图号缺少已确认的外观版本证据'});
    expect(lifecycle.read('historical',sharedId)).toMatchObject({state:'pending',pendingReason:'图号存在跨外观或共用关系，外观证据不唯一'});
    expect(lifecycle.read('historical',unmappedId)).toMatchObject({state:'pending',pendingReason:'图号的主类别或项目明细未匹配'});
    const packageId = db.prepare(`insert into outbound_packages(product_id,material_type,package_mode,package_name,
      zip_relative_path,status,created_at) values(?,'initial','current_complete','历史外发','archived.zip','completed','2026-01-01')`)
      .run(productId).lastInsertRowid;
    db.prepare(`insert into outbound_package_items(package_id,project_item_id,historical_drawing_id,project_item_name_snapshot,
      drawing_code_snapshot,file_name_snapshot,relative_path_snapshot,source_batch_name_snapshot)
      values(?,?,?,'铭牌',?,'历史铭牌.pdf','归档/历史铭牌.pdf','历史批次')`).run(packageId,project,aId,a);
    db.prepare('insert into outbound_v2_snapshots(package_id,context_json,files_json,parts_json) values(?,?,?,?)')
      .run(packageId,'{}',JSON.stringify([{drawing:a,file:'历史铭牌.pdf'}]),'[]');
    const outbound = () => ['outbound_packages','outbound_package_items','outbound_v2_snapshots']
      .map(table => db.prepare(`select * from ${table} order by rowid`).all());
    const outboundBefore = outbound();
    batch('02.20260202',b,unknown);
    await scan.scan();
    expect(lifecycle.read('historical',aId)).toMatchObject({state:'replaced',latest:{replacementCode:b}});
    batch('03.20260303',a,unknown);
    await scan.scan();
    expect(lifecycle.read('historical',aId).events.map(event=>event.kind)).toEqual(['baseline','replaced','restored']);
    expect(lifecycle.read('historical',bId)).toMatchObject({state:'replaced',latest:{replacementCode:a}});
    const source = join(productPath,'02.未转曲源文件');
    mkdirSync(source);
    writeFileSync(join(source,`${b}源文件.pdf`),'%PDF 合成源文件');
    await scan.scan();
    expect(lifecycle.read('historical',aId).events.map(event=>event.kind)).toEqual(['baseline','replaced','restored']);
    batch('04.20260404',unknown,sameSlot);
    await scan.scan();
    expect(status.get(aId)).toBe('active');
    expect(lifecycle.read('historical',aId)).toMatchObject({
      state:'pending',pendingReason:'历史图号缺少已确认的外观版本证据',
    });
    rmSync(join(production,'04.20260404',`${sameSlot}（转曲）.pdf`));
    await scan.scan();
    await scan.scan();
    expect(lifecycle.read('historical',aId).events.map(event=>event.kind)).toEqual(['baseline','replaced','restored','cancelled']);
    expect(status.get(aId)).toBe('inactive');
    expect(status.get(unknownId)).toBe('active');
    expect(status.get(sharedId)).toBe('active');
    expect(status.get(unmappedId)).toBe('active');
    expect(preserved.all()).toEqual(bomBefore);
    expect(outbound()).toEqual(outboundBefore);
    expect(db.prepare('select * from drawing_appearance_bindings').all()).toEqual([]);
    expect(readFileSync(join(production,'01.20260101',`${a}（转曲）.pdf`),'utf8')).toBe('%PDF 合成定稿');
  } finally {
    db.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
