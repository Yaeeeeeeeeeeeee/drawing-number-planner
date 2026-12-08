import {expect,test} from '@playwright/test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {openDatabase} from '../../src/db/database';
import {parseDrawingCode} from '../../src/core/drawings/drawing-code';
import {parseMaterialBatch} from '../../src/core/files/material-batch-parser';
import {PRODUCTION_CHANGE_DIRECTORIES} from '../../src/core/files/material-directory-policy';
import {startServer} from '../../src/server/start-server';

test('shows audited T40 batch facts without appearance versions or lifecycle events',async({page},info)=>{
  const dir=mkdtempSync(join(tmpdir(),'lifecycle-v3-facts-'));
  const server=await startServer({dataDir:dir,port:0,rendererDir:resolve('dist/renderer')});
  const db=openDatabase(join(dir,'planner.db'));
  try {
    const samples=JSON.parse(readFileSync(resolve('tests/fixtures/t40-batch-facts.json'),'utf8')) as Array<[string,string[]]>;
    const time='2026-12-07T00:00:00Z';
    const base='洗碗机\\SKDWT040JP-T40\\'+PRODUCTION_CHANGE_DIRECTORIES[0];
    const insertDrawing=db.prepare(`insert into historical_drawing_numbers
      (full_code,brand_code,product_size_code,appearance_code,color_code,main_category_code,project_item_code,sequence,first_seen_at,last_seen_at)
      values(?,?,?,?,?,?,?,?,?,?)`);
    const insertBatch=db.prepare(`insert into material_batches
      (relative_path,product_directory,name,sequence_number,business_date,recognition_status,first_seen_at,last_seen_at)
      values(?,?,?,?,?,'recognized',?,?)`);
    const insertFile=db.prepare(`insert into pdf_files
      (relative_path,path_key,file_name,material_batch_id,historical_drawing_id,match_status,conversion_type,detected_codes_json,size_bytes,modified_at,scanned_at,is_present)
      values (?,lower(?),?,?,?,'matched','outlined','[]',1,?,?,1)`);
    const ids=new Map<string,number>();
    for(const [name,codes] of samples){
      const batch=parseMaterialBatch(base+'\\'+name+'\\test.pdf')!;
      const batchId=insertBatch.run(batch.relativePath,batch.productDirectory,name,batch.sequenceNumber,batch.businessDate,time,time).lastInsertRowid;
      for(const code of codes){
        const c=parseDrawingCode(code)!;
        if(!ids.has(code)) ids.set(code,Number(insertDrawing.run(code,c.brandCode,c.productSizeCode,c.appearanceCode,c.colorCode,c.mainCategoryCode,c.projectItemCode,c.sequence,time,time).lastInsertRowid));
        const path=batch.relativePath+'\\'+code+'（转曲）.pdf';
        insertFile.run(path,path,code+'（转曲）.pdf',batchId,ids.get(code),time,time);
      }
    }
    const tables=['drawing_numbers','historical_drawing_numbers','product_appearance_versions','pdf_files','material_batches',
      'drawing_lifecycle_batch_paths','drawing_lifecycle_batches','drawing_lifecycle_heads','drawing_lifecycle_events',
      'drawing_lifecycle_status_events','drawing_lifecycle_scope_events'];
    const snapshot=()=>Object.fromEntries(tables.map(table=>[table,db.prepare('select * from '+table).all()]));
    const before=snapshot();
    expect(before.pdf_files).toHaveLength(120);
    expect(before.product_appearance_versions).toHaveLength(0);
    expect(before.drawing_lifecycle_events).toHaveLength(0);
    const observations=new Map<string,string[]>();
    for(const [batch,codes] of samples) for(const code of codes) observations.set(code,[...(observations.get(code)??[]),batch]);
    for(const [code,names] of observations){
      const response=await page.request.get(server.url+'/api/drawings/'+(-ids.get(code)!));
      expect(response.ok()).toBe(true);
      const detail=await response.json();
      expect(detail.batchFacts.map((fact:{name:string})=>fact.name)).toEqual(names);
      expect(detail.lifecycle.events).toEqual([]);
    }
    const persistent=[...observations].find(([,names])=>names.length===8)![0];
    await page.goto(server.url);
    await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'图号库',exact:true}).click();
    await page.getByRole('button',{name:persistent,exact:true}).click();
    const facts=page.getByRole('list',{name:'批次生命周期'});
    await expect(facts.getByRole('listitem')).toHaveCount(8);
    await expect(page.getByRole('complementary',{name:'图号详情'}).locator('.drawing-judgment-note')).toContainText('待判定');
    await expect(facts.getByText('已识别定稿',{exact:true})).toHaveCount(8);
    await facts.getByText('查看定稿 PDF（1）').first().click();
    await facts.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('T40-03批次事实.png')});
    expect(snapshot()).toEqual(before);
  } finally {
    db.close();
    await server.close();
    rmSync(dir,{recursive:true,force:true});
  }
});
