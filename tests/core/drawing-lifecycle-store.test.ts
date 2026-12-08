import { migrateLifecycleRevisions } from '../../src/db/schema-v30-lifecycle-revisions';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type PlannerDatabase } from '../../src/db/database';
import { drawingLifecycleSchema } from '../../src/db/schema-v28-drawing-lifecycle';
import { DrawingLifecycleStore } from '../../src/core/drawings/drawing-lifecycle-store';

let db: PlannerDatabase;
beforeEach(() => {
  db = openDatabase(':memory:');
  db.exec(drawingLifecycleSchema);
  migrateLifecycleRevisions(db);
  db.exec("create table material_batches(id integer primary key, relative_path text)");
  db.exec(`create table drawing_numbers(id integer primary key,status text,deleted_at text,full_code text,deleted_full_code text);
    create table historical_drawing_numbers(id integer primary key,status text,deleted_at text,full_code text,deleted_full_code text);
    insert into drawing_numbers(id,status,deleted_at) values(1,'active',null),(2,'reserved',null),(3,'active','deleted');`);
});
afterEach(() => db.close());

const drawing = (id: number) => ({ id, origin: 'planned' as const, productId: 1, appearanceVersionId: 1, mainCategoryId: 1, projectItemId: 1, colorCode: '0' });
const batch = (id: number, ids: number[]) => ({ id, name: `批次 ${id}`, sequenceNumber: id, businessDate: null, fingerprint: JSON.stringify(ids), drawings: ids.map(drawing) });
const clock = '2026-12-03T09:00:00.000Z';
const status = (id: number) => db.prepare('select status from drawing_numbers where id=?').pluck().get(id);

it('activates a verified baseline, replaces, cancels, and restores with append-only events', () => {
  const service = new DrawingLifecycleStore(db);
  service.observe('workspace', '1:1', [batch(1, [2])], clock);
  expect(status(2)).toBe('active');
  service.observe('workspace', '1:1', [batch(1, [2]), batch(2, [1])], clock);
  expect(service.read('planned', 2).state).toBe('replaced');
  expect(status(2)).toBe('active');
  service.observe('workspace', '1:1', [batch(1, [2]), batch(2, [1]), batch(3, [])], clock);
  expect(status(1)).toBe('voided');
  service.observe('workspace', '1:1', [batch(1, [2]), batch(2, [1]), batch(3, []), batch(4, [1])], clock);
  expect(status(1)).toBe('active');
  expect(service.read('planned', 1).events.map(e=>e.kind)).toEqual(['appeared','cancelled','restored']);
});

it('does not duplicate history and quarantines a changed processed snapshot', () => {
  const service = new DrawingLifecycleStore(db);
  const originals = [batch(1, [1]), batch(2, [2])];
  service.observe('workspace', '1:1', originals, clock);
  service.observe('workspace', '1:1', originals, clock);
  expect(service.read('planned', 2).events).toHaveLength(1);
  service.observe('workspace', '1:1', [batch(1,[1]),batch(2,[1]),batch(3,[3])], clock);
  expect(service.read('planned', 2).state).toBeNull();
  expect(status(2)).toBe('active');
  expect(service.read('planned', 3).events).toHaveLength(0);
});

it('preserves ambiguous candidate statuses while cancelling an independent slot', () => {
  const service = new DrawingLifecycleStore(db);
  db.prepare("update drawing_numbers set deleted_at=null where id=3").run();
  const baseline = batch(1, [1, 2, 3]);
  baseline.drawings[1].colorCode = '1';
  baseline.drawings[2].projectItemId = 2;
  service.observe('workspace', 'product', [baseline], clock);
  expect(service.read('planned', 1).state).toBeNull();
  service.observe('workspace', 'product', [baseline, batch(2, [1])], clock);
  expect(service.read('planned', 2).state).toBeNull();
  expect(status(2)).toBe('reserved');
  expect(status(3)).toBe('voided');
});

it('quarantines a switch in ordering that would move an older processed batch past the head', () => {
  const service = new DrawingLifecycleStore(db);
  const older = {...batch(1,[1]), businessDate:'2026-03-01'};
  const head = {...batch(2,[2]), businessDate:'2026-01-01'};
  service.observe('workspace','product',[older,head],clock);
  const newcomer = {...batch(3,[]), sequenceNumber:null, businessDate:'2026-02-01'};
  service.observe('workspace','product',[older,head,newcomer],clock);
  expect(service.read('planned',2).latest?.reason).toBe('批次排序与已确认的历史顺序冲突');
  expect(service.readState('planned',2,'workspace')).toMatchObject({state:null,judgmentStatus:'confirmation-required'});
  expect(service.read('planned',2).anomalies).toEqual([
    expect.objectContaining({reason:'批次排序与已确认的历史顺序冲突',recordedAt:clock}),
  ]);
  expect(status(2)).toBe('active');
  expect(db.prepare('select batch_id from drawing_lifecycle_heads').pluck().get()).toBe(2);
});

it('keeps the replacement chain and only adds history for an older batch discovered later', () => {
  const service = new DrawingLifecycleStore(db);
  db.prepare("update drawing_numbers set deleted_at=null where id=3").run();
  const observations = [batch(2,[1]),batch(3,[2]),batch(4,[3]),batch(5,[1])];
  for (let index=1; index<=observations.length; index++) {
    service.observe('workspace','product',observations.slice(0,index),clock);
  }
  expect(service.read('planned',1).events.map(e=>e.kind)).toEqual(['baseline','replaced','restored']);
  expect(service.read('planned',2).events.map(e=>[e.kind,e.replacementId])).toEqual([['appeared',null],['replaced',3]]);
  expect(service.read('planned',3).events.map(e=>[e.kind,e.replacementId])).toEqual([['appeared',null],['replaced',1]]);
  service.observe('workspace','product',[batch(1,[2]),...observations],clock);
  expect(service.read('planned',2).events.map(e=>e.kind)).toEqual(['historical','appeared','replaced']);
  expect(service.read('planned',1).state).toBe('current');
  expect(status(1)).toBe('active');
});

it('keeps the head and business state when new batches tie at the highest sequence', () => {
  const service = new DrawingLifecycleStore(db);
  const baseline = batch(1,[2]);
  service.observe('workspace','product',[baseline],clock);
  service.observe('workspace','product',[baseline,batch(2,[]),{...batch(3,[1]),sequenceNumber:2}],clock);
  expect(service.read('planned',2).state).toBeNull();
  expect(service.read('planned',2).latest?.reason).toBe('无法确定批次业务顺序');
  expect(status(2)).toBe('active');
});

it('does not use positive evidence before a baseline or when batch order conflicts', () => {
  const service = new DrawingLifecycleStore(db);
  const old = batch(1,[1]);
  const next = batch(2,[2]);
  service.observe('workspace','product',[old,next],clock,{complete:false});
  expect(status(2)).toBe('reserved');
  service.observe('workspace','product',[old],clock);
  service.observe('workspace','product',[old,next,{...batch(3,[]),sequenceNumber:2}],clock,{complete:false});
  expect(status(1)).toBe('active');
  expect(status(2)).toBe('reserved');
  expect(service.read('planned',2).events).toEqual([]);
});

it('preserves a manual stop when an already used positive observation becomes a complete batch', () => {
  const service = new DrawingLifecycleStore(db);
  const old = batch(1,[1]);
  const next = batch(2,[2]);
  service.observe('workspace','product',[old],clock);
  service.observe('workspace','product',[old,next],clock,{complete:false});
  expect(status(2)).toBe('active');
  expect(status(1)).toBe('active');
  db.prepare("update drawing_numbers set status='voided' where id=2").run();
  service.recordManualStatus('workspace','planned',2,'active','voided',clock);
  service.observe('workspace','product',[old,next],clock);
  expect(status(2)).toBe('voided');
  expect(service.read('planned',1).state).toBe('replaced');
  expect(service.read('planned',2)).toMatchObject({state:null,judgmentStatus:'confirmation-required'});
  expect(service.read('planned',2).events.map(event=>event.kind)).toEqual(['appeared']);
});

it('replays all verified batches in business order on the very first scan', () => {
  const service = new DrawingLifecycleStore(db);
  const history = [batch(4,[]),batch(2,[2]),batch(1,[1]),batch(3,[1])];
  for (let pass=0; pass<2; pass++) {
    service.observe('workspace','product',history,clock);
    expect(service.read('planned',1).events.map(event=>event.kind))
      .toEqual(['baseline','replaced','restored','cancelled']);
    expect(status(1)).toBe('voided');
  }
});

it('recalculates earlier confirmed facts, retains superseded events and does not rewrite applied business state', () => {
  const service = new DrawingLifecycleStore(db);
  const strict = {complete:true,strict:true};
  const initial = [batch(2,[2]),batch(3,[1])];
  service.observe('workspace','product',initial,clock,strict);
  expect(status(1)).toBe('active');
  expect(status(2)).toBe('voided');
  const backfill = [batch(1,[1]),...initial];
  service.observe('workspace','product',backfill,clock,strict);
  expect(service.read('planned',1).events.map(e=>e.kind)).toEqual(['baseline','replaced','restored']);
  expect(db.prepare('select distinct revision from drawing_lifecycle_events order by revision').pluck().all()).toEqual([1,2]);
  service.observe('workspace','product',backfill,clock,strict);
  expect(db.prepare('select count(*) from drawing_lifecycle_revisions').pluck().get()).toBe(2);
  service.observe('workspace','product',[batch(1,[1]),batch(2,[2]),batch(3,[2])],clock,strict);
  expect(status(1)).toBe('active');
  expect(status(2)).toBe('voided');
  expect(service.read('planned',1)).toMatchObject({judgmentStatus:'confirmation-required',pendingReason:expect.stringContaining('历史证据修订')});
  expect(service.read('planned',1).events.at(-1)?.kind).toBe('restored');
});

it('clears a corrected candidate conflict, treats an unlogged old stop as baseline and protects a logged decision', () => {
  const service = new DrawingLifecycleStore(db);
  const strict = {complete:true,strict:true};
  db.prepare("update drawing_numbers set status='voided' where id=1").run();
  service.observe('workspace','product',[batch(1,[1,2])],clock,strict);
  expect(service.read('planned',1)).toMatchObject({state:null,judgmentStatus:'confirmation-required'});
  expect(status(1)).toBe('voided');
  service.observe('workspace','product',[batch(1,[1])],clock,strict);
  expect(status(1)).toBe('active');
  expect(service.read('planned',1)).toMatchObject({state:'current',judgmentStatus:'normal'});
  db.prepare("update drawing_numbers set status='voided' where id=1").run();
  service.recordManualStatus('workspace','planned',1,'active','voided',clock);
  const history = [batch(1,[1]),batch(2,[1])];
  service.observe('workspace','product',history,clock,strict);
  service.observe('workspace','product',history,clock,strict);
  expect(status(1)).toBe('voided');
  expect(service.read('planned',1)).toMatchObject({state:null,judgmentStatus:'confirmation-required',
    systemEvents:[expect.objectContaining({previousStatus:'active',newStatus:'voided',actor:expect.any(String),source:'drawing-library'})]});
  expect(db.prepare('select count(*) from drawing_lifecycle_revisions').pluck().get()).toBe(3);
  service.observe('workspace','product',[...history,batch(3,[2])],clock,strict);
  expect(status(1)).toBe('voided');
  expect(status(2)).toBe('active');
  expect(service.read('planned',1)).toMatchObject({state:'replaced',judgmentStatus:'normal'});
});
