import type { PlannerDatabase } from './database.js';

export function migrateLifecycleRevisions(db: PlannerDatabase): void {
  const hasColumn = (table:string,column:string) => db.prepare('select 1 from pragma_table_info(?) where name=?').get(table,column);
  if (!hasColumn('drawing_lifecycle_events','revision')) db.exec(`
    alter table drawing_lifecycle_events rename to drawing_lifecycle_events_v29;
    create table drawing_lifecycle_events (
      id integer primary key, workspace text not null, scope text not null,
      origin text not null check(origin in ('planned','historical')), record_id integer not null,
      kind text not null, batch_id integer not null, batch_name text not null, sequence_number integer, business_date text,
      recorded_at text not null, replacement_origin text, replacement_id integer,
      revision integer not null default 0,
      unique(workspace,scope,revision,origin,record_id,kind,batch_id)
    );
    insert into drawing_lifecycle_events select *,0 from drawing_lifecycle_events_v29;
    drop table drawing_lifecycle_events_v29;
    create index drawing_lifecycle_event_identity on drawing_lifecycle_events(origin,record_id,id);
  `);
  if (!hasColumn('drawing_lifecycle_status_events','actor')) db.exec(`
    alter table drawing_lifecycle_status_events add column actor text;
    alter table drawing_lifecycle_status_events add column source text;
    alter table drawing_lifecycle_status_events add column reason text;
  `);
  db.exec(`
    create table if not exists drawing_lifecycle_revisions (
      workspace text not null, scope text not null, revision integer not null,
      fingerprint text not null, rule_version text not null, inputs text not null check(json_valid(inputs)),
      recorded_at text not null, applied integer not null check(applied in (0,1)), primary key(workspace,scope,revision)
    );
  `);
}
