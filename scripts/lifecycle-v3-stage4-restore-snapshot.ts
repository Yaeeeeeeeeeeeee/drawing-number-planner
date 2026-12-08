/** Offline recovery into a new path, using a user-authorized pre-migration snapshot. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';

const [input, digest, output] = process.argv.slice(2);
assert(input && output && /^[0-9a-f]{64}$/i.test(digest ?? '') && resolve(input)!==resolve(output),
  'usage: <offline-pre-upgrade-snapshot> <SHA-256> <new-output-file>');
for (const path of [input,output]) for (const ext of ['-wal','-shm','-journal']) {
  assert(!existsSync(path+ext), 'Close SQLite and use a complete standalone snapshot');
}
const hash = (filename:string) => createHash('sha256').update(readFileSync(filename)).digest('hex');
assert.equal(hash(input),digest.toLowerCase(),'Snapshot hash mismatch');
const db = new Database(input,{readonly:true,fileMustExist:true});
let schema: number;
try {
  db.pragma('query_only=ON');
  schema = Number(db.prepare('select max(version) from schema_migrations').pluck().get());
  assert([27,28,29].includes(schema),'Expected pre-upgrade Schema 27, 28 or 29');
  assert.equal(db.pragma('quick_check',{simple:true}),'ok');
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
} finally { db.close(); }
copyFileSync(input,output,constants.COPYFILE_EXCL);
assert.equal(hash(output),digest.toLowerCase());
console.log(JSON.stringify({output,schema,sha256:hash(output)}));
