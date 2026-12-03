export const drawingLifecycleSchema = `
  create table if not exists drawing_lifecycle_batch_paths (
    id integer primary key, workspace text not null, path text not null, unique(workspace,path)
  );
  create table if not exists drawing_lifecycle_batches (
    workspace text not null, scope text not null, batch_id integer not null,
    fingerprint text not null, snapshot text not null check(json_valid(snapshot)),
    primary key(workspace, scope, batch_id)
  );
  create table if not exists drawing_lifecycle_heads (
    workspace text not null, scope text not null, batch_id integer not null,
    reason text, primary key(workspace, scope)
  );
  create table if not exists drawing_lifecycle_events (
    id integer primary key, workspace text not null, scope text not null,
    origin text not null check(origin in ('planned','historical')), record_id integer not null,
    kind text not null, batch_id integer not null, batch_name text not null, sequence_number integer, business_date text,
    recorded_at text not null, replacement_origin text, replacement_id integer,
    unique(workspace, scope, origin, record_id, kind, batch_id)
  );
  create table if not exists drawing_lifecycle_status_events (
    id integer primary key, workspace text not null,
    origin text not null check(origin in ('planned','historical')), record_id integer not null,
    previous_status text not null, new_status text not null, recorded_at text not null
  );
  create table if not exists drawing_lifecycle_scope_events (
    id integer primary key, workspace text not null, scope text not null,
    reason text not null, recorded_at text not null
  );
  create index if not exists drawing_lifecycle_scope_event_identity on drawing_lifecycle_scope_events(workspace,scope,id);
  create index if not exists drawing_lifecycle_status_identity on drawing_lifecycle_status_events(workspace,origin,record_id,id);
  create index if not exists drawing_lifecycle_event_identity on drawing_lifecycle_events(origin, record_id, id);
`;
