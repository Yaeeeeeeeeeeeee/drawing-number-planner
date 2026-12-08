import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type PlannerDatabase } from '../../src/db/database';
import { migrateDatabase } from '../../src/db/migrations';

let database: PlannerDatabase;
const safety = { databaseExists: false, createBackup: () => undefined };

beforeEach(() => {
  database = openDatabase(':memory:');
  migrateDatabase(database, safety);
  database.exec(`drop table if exists drawing_lifecycle_scope_events;
    drop table if exists drawing_lifecycle_status_events;
    drop table if exists drawing_lifecycle_events;
    drop table if exists drawing_lifecycle_heads;
    drop table if exists drawing_lifecycle_batches;
    drop table if exists drawing_lifecycle_batch_paths;
    drop table if exists drawing_lifecycle_traversal; drop table if exists drawing_lifecycle_revisions; delete from schema_migrations where version>=28;`);
});
afterEach(() => database.close());

it('adds isolated lifecycle tables without backfilling events or changing existing tables', () => {
  const before = database.prepare("select name,sql from sqlite_master where name not like 'sqlite_%' order by name").all();
  expect(migrateDatabase(database, safety)).toEqual({from:27,to:30});
  expect(database.prepare('select count(*) from drawing_lifecycle_events').pluck().get()).toBe(0);
  expect(database.prepare("select name,sql from sqlite_master where name not like 'sqlite_%' and name not like 'drawing_lifecycle_%' order by name").all()).toEqual(before);
  expect(database.pragma('foreign_key_check')).toEqual([]);
});

it('rolls back the new tables and leaves the schema ledger at 27 on failure', () => {
  database.exec("create trigger fail_lifecycle_upgrade before insert on schema_migrations when NEW.version=28 begin select raise(abort,'test lifecycle migration rollback'); end");
  expect(() => migrateDatabase(database, safety)).toThrow('test lifecycle migration rollback');
  expect(database.prepare('select max(version) from schema_migrations').pluck().get()).toBe(27);
  expect(database.prepare("select name from sqlite_master where name like 'drawing_lifecycle_%'").all()).toEqual([]);
});
