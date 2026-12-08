import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync, linkSync, lstatSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { verifyManifest } from './comprehensive-delivery-integrity.mjs';

const [baselineArg,destinationArg] = process.argv.slice(2);
assert(baselineArg && destinationArg);
const baseline = resolve(baselineArg);
const destination = resolve(destinationArg);
assert(!existsSync(destination),'Use a new payload directory');
const revision = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert.equal(execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim(),'');
const packageManifest=JSON.parse(readFileSync('package.json','utf8'));
const originalManifest=JSON.parse(readFileSync(join(baseline,'delivery-manifest.json'),'utf8'));
assert.equal(originalManifest.platform,'win32-x64');
const before=verifyManifest(baseline,originalManifest);
const { build } = createRequire(resolve('package.json'))('esbuild');
const app = join(destination,'resources/app');
const manifestData = () => JSON.parse(readFileSync(join(originalApp,'acceptance-version.json'),'utf8'));
const originalApp=join(baseline,'resources/app');
const old=manifestData();
assert.equal(old.revision,'3c84d71d8cf3ff210db8e662f164e2b9533c6956');
assert.equal(old.bundledSample,false);
function linkedCopy(from,to) {
  const stat=lstatSync(from);
  assert(!stat.isSymbolicLink(),'Unexpected linked input');
  if(stat.isDirectory()) {
    mkdirSync(to,{recursive:false});
    for(const entry of readdirSync(from)) linkedCopy(join(from,entry),join(to,entry));
  } else {
    assert(stat.isFile());
    linkSync(from,to);
  }
}
linkedCopy(baseline,destination);
for (const filename of ['delivery-manifest.json','验收说明.txt','先看这里-验收说明.txt','upgrade-profile-verification.json']) {
  rmSync(join(destination,filename),{force:true});
}
for (const filename of ['acceptance-version.json','acceptance-entry.cjs','production-profile.cjs','initialize-empty-acceptance.cjs']) {
  unlinkSync(join(app,filename));
}
rmSync(join(app,'dist'),{recursive:true});
mkdirSync(join(app,'dist/main'),{recursive:true});
cpSync('dist/renderer',join(app,'dist/renderer'),{recursive:true});
cpSync('dist/main/preload.cjs',join(app,'dist/main/preload.cjs'));
cpSync('scripts/production-entry.cjs',join(app,'acceptance-entry.cjs'));
cpSync('scripts/production-profile.cjs',join(app,'production-profile.cjs'));
const banner="import {createRequire as __packageRequire} from 'node:module'; const require=__packageRequire(import.meta.url);";
for (const entry of ['main/index','service/entry']) {
  await build({entryPoints:[`src/${entry}.ts`],outfile:join(app,`dist/${entry}.js`),
    bundle:true,platform:'node',format:'esm',target:'node24',external:['electron','better-sqlite3'],banner:{js:banner}});
}
await build({entryPoints:['scripts/initialize-empty-acceptance.ts'],outfile:join(app,'initialize-empty-acceptance.cjs'),
  bundle:true,platform:'node',format:'cjs',target:'node24',external:['better-sqlite3']});
const {CURRENT_SCHEMA_VERSION:schemaVersion}=await import('../dist/db/migrations.js');
writeFileSync(join(app,'acceptance-version.json'),JSON.stringify({revision,applicationVersion:packageManifest.version,
  schemaVersion,profile:old.profile,bundledSample:false},null,2));
writeFileSync(join(destination,'阶段4测试包说明.txt'),`阶段4隔离验收候选
源码 ${revision}
数据库 Schema ${schemaVersion}
仅在隔离数据目录测试。开始之前核验并保存用户批准的数据库快照。软件安装后选择隔离副本或创建独立空库。
`);
const files=[];
function verifyTree(dir) {
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    const p=join(dir,entry.name);
    if(entry.isDirectory()) verifyTree(p);
    else {
      assert(!/\.(db|sqlite|sqlite3|pdf)(-wal|-shm)?$/i.test(entry.name),'Unexpected bundled business data');
      files.push({path:p.slice(destination.length+1).replaceAll('\\','/'),
        sha256:createHash('sha256').update(readFileSync(p)).digest('hex')});
    }
  }
}
verifyTree(destination);
const manifest={revision,platform:'win32-x64',baseRevision:old.revision,files:files.sort((a,b)=>a.path.localeCompare(b.path))};
writeFileSync(join(destination,'delivery-manifest.json'),JSON.stringify(manifest,null,2));
verifyManifest(destination,manifest);
assert.deepEqual(verifyManifest(baseline,originalManifest),before);
console.log(JSON.stringify({revision,schemaVersion,destination:basename(destination),retainedRuntime:old.revision,files:files.length}));
