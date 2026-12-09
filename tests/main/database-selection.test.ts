import { CURRENT_SCHEMA_VERSION } from '../../src/db/migrations';
// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import Database from 'better-sqlite3';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync,readdirSync,renameSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import * as safety from '../../src/main/database-validation';
import {initializeEmptyAcceptanceDatabase} from '../../scripts/initialize-empty-acceptance';
const {prepareProductionProfile}=createRequire(import.meta.url)('../../scripts/production-profile.cjs');
const roots:string[]=[];
afterEach(()=>{vi.restoreAllMocks();for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){const root=mkdtempSync(join(tmpdir(),'reselect-'));roots.push(root);const old=join(root,'old'),target=join(root,'target');for(const dir of [old,target]){mkdirSync(dir);initializeEmptyAcceptanceDatabase(join(dir,'planner.db'));}return{root,old,target,input:{appData:root,databaseSafety:safety,initializeDatabase:initializeEmptyAcceptanceDatabase,chooseMode:async()=>'existing',chooseDatabase:async()=>join(old,'planner.db')}};}
it.each(['future','unrecognized','incomplete-ledger','incompatible','foreign-key','corrupt'])('rejects %s without modifying target or saved profile',async kind=>{const {root,target,input}=fixture();await prepareProductionProfile(input);const config=join(root,'DrawingNumberPlanner/profile.json'),previous=readFileSync(config),file=join(target,'planner.db');const db=new Database(file);if(kind==='future')db.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(CURRENT_SCHEMA_VERSION+1,new Date().toISOString());if(kind==='unrecognized')db.exec('DROP TABLE schema_migrations');if(kind==='incomplete-ledger')db.exec('DELETE FROM schema_migrations WHERE version=4');if(kind==='incompatible')db.exec('DROP TABLE products');if(kind==='foreign-key')db.exec("PRAGMA foreign_keys=OFF;INSERT INTO products(id,brand_id,model,product_size_id,product_category,created_at)VALUES(100,999,'broken',999,'broken','2026-01-01')");db.close();if(kind==='corrupt')writeFileSync(file,'not sqlite');const bytes=readFileSync(file);await expect(prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>target})).rejects.toThrow();expect(readFileSync(config)).toEqual(previous);expect(readFileSync(file).equals(bytes)).toBe(true);});
it('cancels explicit reselection with no backup or profile changes',async()=>{const {root,old,input}=fixture();await prepareProductionProfile(input);const config=join(root,'DrawingNumberPlanner/profile.json'),previous=readFileSync(config),files=readdirSync(old);expect(await prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>null})).toBeNull();expect(readFileSync(config)).toEqual(previous);expect(readdirSync(old)).toEqual(files);});
it('avoids automatic backups and starts target before saving the new profile',async()=>{const {root,old,target,input}=fixture();await prepareProductionProfile(input);const config=join(root,'DrawingNumberPlanner/profile.json');const previous=readFileSync(config);let started=false;await prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>target,beforeSwitch:async()=>{},verifyStartup:async(dir:string)=>{expect(dir).toBe(target);expect(readFileSync(config)).toEqual(previous);expect(readdirSync(old)).not.toContain('backups');started=true;}});expect(started).toBe(true);expect(JSON.parse(readFileSync(config,'utf8')).dataDir).toBe(target);});
it.each(['startup','migration','write'])('preserves saved profile on %s failure and permits retry',async kind=>{const {root,target,input}=fixture();await prepareProductionProfile(input);const config=join(root,'DrawingNumberPlanner/profile.json'),previous=readFileSync(config);if(kind==='write')vi.spyOn(createRequire(import.meta.url)('node:fs'),'renameSync').mockImplementation(()=>{throw Error('write failed');});await expect(prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>target,databaseSafety:kind==='migration'?{...safety,prepareExistingProductionDatabase(){throw Error('migration failed');}}:safety,verifyStartup:async()=>{if(kind==='startup')throw Error('startup failed');}})).rejects.toThrow();expect(readFileSync(config)).toEqual(previous);vi.restoreAllMocks();expect(await prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>target})).toBe(target);});

it.each(['existing','fresh'])('can select %s while preserving a damaged previous database', async mode => {
  const {old,target,input} = fixture();
  await prepareProductionProfile(input);
  const damaged = join(old,'planner.db');
  writeFileSync(damaged,'damaged');
  await prepareProductionProfile({...input,forceSelection:true,chooseMode:async()=>mode,chooseDatabase:async()=>target});
  expect(readFileSync(damaged,'utf8')).toBe('damaged');
  expect(readdirSync(old)).not.toContain('backups');
});
it('rejects a selected filename that would resolve to a different runtime database', async () => {
  const {root,target,input}=fixture(); await prepareProductionProfile(input);
  const config=join(root,'DrawingNumberPlanner/profile.json'), previous=readFileSync(config);
  const selected=join(target,'PLANNER.DB'); renameSync(join(target,'planner.db'),selected);
  // On Windows these spellings identify the same file; this case models a
  // case-sensitive volume where the runtime's fixed name would be absent.
  if (process.platform==='win32') return;
  const bytes=readFileSync(selected), beforeSwitch=vi.fn();
  await expect(prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>selected,beforeSwitch})).rejects.toThrow();
  expect(readFileSync(config)).toEqual(previous); expect(readFileSync(selected).equals(bytes)).toBe(true);
  expect(readdirSync(target)).toEqual(['PLANNER.DB']); expect(beforeSwitch).not.toHaveBeenCalled();
});
it('does not substitute a different case-sensitive file merely because the platform is Windows',async(context)=>{
 const {root,target,input}=fixture();await prepareProductionProfile(input);
 const config=join(root,'DrawingNumberPlanner/profile.json'),previous=readFileSync(config),selected=join(target,'PLANNER.DB');
 writeFileSync(selected,readFileSync(join(target,'planner.db')));
 if(realpathSync.native(selected)===realpathSync.native(join(target,'planner.db')))context.skip();
 const descriptor=Object.getOwnPropertyDescriptor(process,'platform')!;
 try{
  Object.defineProperty(process,'platform',{...descriptor,value:'win32'});
  await expect(prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>selected})).rejects.toThrow('不一致');
  expect(readFileSync(config)).toEqual(previous);
 }finally{Object.defineProperty(process,'platform',descriptor);}
});

it('shows the checked path and schema before quiescing and honors cancellation',async()=>{
 const {root,old,target,input}=fixture(); await prepareProductionProfile(input);
 const previous=readFileSync(join(root,'DrawingNumberPlanner/profile.json')); const beforeSwitch=vi.fn();
 const confirmDatabase=vi.fn(async(summary:{path:string;schemaVersion:number})=>{expect(summary).toEqual({path:join(target,'planner.db'),schemaVersion:30});return false;});
 expect(await prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>target,confirmDatabase,beforeSwitch})).toBeNull();
 expect(confirmDatabase).toHaveBeenCalledOnce();expect(beforeSwitch).not.toHaveBeenCalled();expect(readFileSync(join(root,'DrawingNumberPlanner/profile.json'))).toEqual(previous);expect(readdirSync(old)).toEqual(['planner.db']);
});
it('restores exact profile bytes after renderer activation fails following commit and restarts on the old database',async()=>{
 const {root,old,target,input}=fixture();await prepareProductionProfile(input);
 const config=join(root,'DrawingNumberPlanner/profile.json'),previous=readFileSync(config),oldHash=createHash('sha256').update(readFileSync(join(old,'planner.db'))).digest('hex');
 await expect(prepareProductionProfile({...input,forceSelection:true,chooseDatabase:async()=>target,beforeSwitch:async()=>{},activate:async()=>{expect(JSON.parse(readFileSync(config,'utf8')).dataDir).toBe(target);throw Error('renderer load failed');}})).rejects.toThrow('renderer load failed');
 expect(readFileSync(config)).toEqual(previous);expect(createHash('sha256').update(readFileSync(join(old,'planner.db'))).digest('hex')).toBe(oldHash);
 expect(readdirSync(old)).not.toContain('backups');
 expect(await prepareProductionProfile(input)).toBe(old);
});
it('recovers the old exact profile on restart after an interrupted activation',async()=>{
 const {root,old,target,input}=fixture();await prepareProductionProfile(input);
 const config=join(root,'DrawingNumberPlanner/profile.json'),previous=readFileSync(config);
 writeFileSync(join(root,'DrawingNumberPlanner/profile-switch-pending.json'),JSON.stringify({exists:true,bytes:previous.toString('base64')}));
 writeFileSync(config,JSON.stringify({dataDir:target}));
 expect(await prepareProductionProfile(input)).toBe(old);expect(readFileSync(config)).toEqual(previous);
});
