import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';
import type { PlannerDatabase } from '../../db/database.js';
import { businessBatchRank, selectLatestBusinessBatch, type BusinessOrderedBatch } from '../files/batch-business-order.js';
import { compareClosedBatches, type BatchDrawing } from './drawing-lifecycle-comparison.js';

export interface VerifiedDrawingBatch extends BusinessOrderedBatch {
  name: string;
  fingerprint: string;
  contentFingerprint?: string;
  emptyConfirmation?: string;
  drawings: BatchDrawing[];
}

type Kind = 'baseline' | 'continued' | 'appeared' | 'cancelled' | 'restored' | 'replaced' | 'pending' | 'historical';

type VersionStatus = 'current' | 'cancelled' | 'replaced' | null;
type JudgmentStatus = 'normal' | 'undetermined' | 'confirmation-required';

function versionStatus(event?: { kind: Kind; reason: string | null }): VersionStatus {
  if (!event || event.reason || event.kind === 'pending') return null;
  return event.kind === 'cancelled' || event.kind === 'replaced' ? event.kind : 'current';
}

interface LifecycleEvent {
  kind: Kind;
  batchId: number;
  materialBatchId: number | null;
  batchName: string;
  sequenceNumber: number | null;
  businessDate: string | null;
  recordedAt: string;
  replacementOrigin: BatchDrawing['origin'] | null;
  replacementId: number | null;
  reason: string | null;
  replacementCode: string | null;
}

export class DrawingLifecycleStore {
  constructor(private readonly db: PlannerDatabase, private readonly reportIssue?: (reason:string) => void) {}

  /** The caller supplies observations from a successful traversal. Incomplete attribution only supports positive evidence. */
  observe(workspace: string, scope: string, batches: readonly VerifiedDrawingBatch[], time: string, evidence: { complete: boolean; strict?: boolean } = { complete: true }): void {
    if (evidence.strict && evidence.complete) { this.replayVerifiedScope(workspace,scope,batches,time); return; }
    this.db.transaction(() => {
      const head = this.db.prepare('select batch_id as id, reason from drawing_lifecycle_heads where workspace=? and scope=?')
        .get(workspace, scope) as { id: number; reason: string | null } | undefined;
      const setHead = this.db.prepare(`insert into drawing_lifecycle_heads values (?,?,?,?)
        on conflict(workspace,scope) do update set batch_id=excluded.batch_id, reason=excluded.reason`);
      const snapshots = this.db.prepare(`select batch_id as id, fingerprint, json_type(snapshot)='object' as partial
        from drawing_lifecycle_batches where workspace=? and scope=?`)
        .all(workspace, scope) as {id: number; fingerprint: string; partial: number}[];
      const stored = snapshots.filter(saved => !saved.partial);
      const observed = new Map(batches.map(batch => [batch.id, batch]));
      if (head?.reason === '已处理批次的文件清单发生变化' ||
        snapshots.some(saved => {
          const batch = observed.get(saved.id);
          return (saved.partial ? batch?.contentFingerprint ?? batch?.fingerprint : batch?.fingerprint) !== saved.fingerprint;
        })) {
        this.flagScope(workspace, scope, '已处理批次的文件清单发生变化', time);
        return;
      }
      const selected = selectLatestBusinessBatch([...batches]);
      if (selected.status !== 'selected') {
        this.flagScope(workspace, scope, '无法确定批次业务顺序', time);
        return;
      }
      if (observed.size !== batches.length) throw new Error('批次快照包含重复批次');
      const latest = observed.get(selected.batchId)!;
      const save = this.db.prepare(`insert into drawing_lifecycle_batches values (?,?,?,?,?)
        on conflict(workspace,scope,batch_id) do update set fingerprint=excluded.fingerprint,snapshot=excluded.snapshot
        where json_type(drawing_lifecycle_batches.snapshot)='object'`);
      const add = this.db.prepare(`insert into drawing_lifecycle_events
        (workspace,scope,origin,record_id,kind,batch_id,batch_name,sequence_number,business_date,recorded_at,replacement_origin,replacement_id)
        values (?,?,?,?,?,?,?,?,?,?,?,?) on conflict do nothing`);
      const event = (drawing: BatchDrawing, kind: Kind, batch: VerifiedDrawingBatch, replacement?: BatchDrawing) =>
        add.run(workspace,scope,drawing.origin,drawing.id,kind,batch.id,batch.name,batch.sequenceNumber,batch.businessDate,time,replacement?.origin ?? null,replacement?.id ?? null);
      const sequence = batches.every(batch => batch.sequenceNumber !== null && Number.isFinite(batch.sequenceNumber));
      const rank = (batch: VerifiedDrawingBatch) => sequence ? batch.sequenceNumber! : Date.parse(batch.businessDate!);
      const ordered = [...batches].sort((a,b) => rank(a)-rank(b));
      if (evidence.strict && new Set(ordered.map(rank)).size !== ordered.length) {
        this.flagScope(workspace, scope, '无法确定批次业务顺序', time);
        return;
      }
      const oldHead = head ? observed.get(head.id)! : ordered[0];
      if (batches.some(batch => batch.id !== oldHead.id && rank(batch) === rank(oldHead))) {
        this.flagScope(workspace, scope, '当前有效批次的顺序不唯一', time);
        return;
      }
      if (head && stored.some(batch => rank(observed.get(batch.id)!) > rank(oldHead))) {
        this.flagScope(workspace, scope, '批次排序与已确认的历史顺序冲突', time);
        return;
      }
      const processed = new Set(stored.map(batch => batch.id));
      const unseen = batches.filter(batch => !processed.has(batch.id)).sort((a,b) => rank(a)-rank(b));
      const newBatches = unseen.filter(batch => rank(batch) > rank(oldHead));
      if (newBatches.some((batch,index) => index > 0 && rank(batch) === rank(newBatches[index-1]))) {
        this.flagScope(workspace, scope, '后续批次的顺序不唯一', time);
        return;
      }

      const alreadyAppeared = this.db.prepare(`select 1 from drawing_lifecycle_events
        where workspace=? and scope=? and origin=? and record_id=? and kind='appeared' and batch_id=?`);
      const activate = (drawing: BatchDrawing, batch: VerifiedDrawingBatch) =>
        Boolean(alreadyAppeared.get(workspace,scope,drawing.origin,drawing.id,batch.id))
        || (!evidence.strict || !this.isManualSuspension(drawing)) && this.writeStatus(drawing, true);
      const hasUnresolvedConflict = () => evidence.strict && Boolean(this.db.prepare(
        "select 1 from drawing_lifecycle_events where workspace=? and scope=? and kind='pending' limit 1",
      ).get(workspace,scope));

      if (!evidence.complete) {
        if (!head) {
          this.reportIssue?.('批次证据不完整，暂不能建立首条基线');
          return;
        }
        this.flagScope(workspace, scope, '批次识别或图号、产品及外观归属待确认', time);
        if (newBatches.at(-1)?.id !== latest.id) return;
        const previousIdentities = new Set(batches.filter(batch => batch.id !== latest.id)
          .flatMap(batch => batch.drawings.map(drawing => `${drawing.origin}:${drawing.id}`)));
        const seen = this.db.prepare(`select 1 from drawing_lifecycle_events
          where workspace=? and scope=? and origin=? and record_id=? limit 1`);
        for (const change of compareClosedBatches(oldHead.drawings, latest.drawings)) {
          if (change.kind !== 'appeared' && change.kind !== 'replaced') continue;
          const drawing = change.current;
          if (previousIdentities.has(`${drawing.origin}:${drawing.id}`)
            || seen.get(workspace,scope,drawing.origin,drawing.id)) continue;
          if (activate(drawing, latest)) {
            save.run(workspace,scope,latest.id,latest.contentFingerprint ?? latest.fingerprint,JSON.stringify({ partial: true }));
            event(drawing, 'appeared', latest);
          }
        }
        return;
      }

      for (const batch of unseen) {
        save.run(workspace, scope, batch.id, batch.fingerprint, JSON.stringify(batch.drawings));
        if (batch.id === oldHead.id && !head) {
          for (const change of compareClosedBatches([], batch.drawings)) {
            if (change.kind === 'appeared' && activate(change.current,batch)) event(change.current, 'baseline', batch);
            if (change.kind === 'pending') {
              this.reportIssue?.('同组存在多个候选图号或颜色不一致');
              for (const drawing of change.current) event(drawing, 'pending', batch);
            }
          }
        } else if (rank(batch) < rank(oldHead)) {
          for (const drawing of batch.drawings) event(drawing, 'historical', batch);
        }
      }
      const pendingInBatch = this.db.prepare(`select 1 from drawing_lifecycle_events
        where workspace=? and scope=? and origin=? and record_id=? and batch_id=? and kind='pending'`);
      let previous = oldHead;
      for (const batch of newBatches) {
        for (const change of compareClosedBatches(previous.drawings, batch.drawings)) {
          if ((change.kind === 'cancelled' || change.kind === 'replaced') &&
            pendingInBatch.get(workspace, scope, change.previous.origin, change.previous.id, previous.id)) {
            event(change.previous, 'pending', batch);
            if (change.kind === 'replaced') event(change.current, 'pending', batch);
            continue;
          }
          if (hasUnresolvedConflict()) {
            const affected = change.kind === 'pending' ? [...change.previous,...change.current]
              : change.kind === 'cancelled' ? [change.previous]
              : change.kind === 'replaced' ? [change.previous,change.current] : [change.current];
            for (const drawing of affected) event(drawing,'pending',batch);
            continue;
          }
          switch (change.kind) {
            case 'continued': event(change.current, 'continued', batch); break;
            case 'cancelled':
              if (this.writeStatus(change.previous, false)) event(change.previous, 'cancelled', batch);
              break;
            case 'replaced':
              if (activate(change.current, batch)) {
                if (evidence.strict) this.writeStatus(change.previous, false);
                event(change.previous, 'replaced', batch, change.current);
                event(change.current, this.hasEarlierUse(workspace, scope, change.current) ? 'restored' : 'appeared', batch);
              } else {
                event(change.previous, 'pending', batch);
              }
              break;
            case 'appeared':
              if (activate(change.current, batch)) {
                event(change.current, this.hasEarlierUse(workspace, scope, change.current) ? 'restored' : 'appeared', batch);
              }
              break;
            case 'pending':
              this.reportIssue?.('同组存在多个候选图号或颜色不一致');
              for (const drawing of [...change.previous, ...change.current]) event(drawing, 'pending', batch);
          }
        }
        previous = batch;
      }
      setHead.run(workspace, scope, head && !newBatches.length ? oldHead.id : latest.id, null);
    }).immediate();
  }

  private replayVerifiedScope(workspace:string, scope:string, batches:readonly VerifiedDrawingBatch[], time:string):void {
    this.db.transaction(()=>{
      const order = businessBatchRank(batches);
      const head = this.db.prepare('select batch_id as id,reason from drawing_lifecycle_heads where workspace=? and scope=?')
        .get(workspace,scope) as {id:number;reason:string|null}|undefined;
      const snapshots = this.db.prepare('select batch_id as id,fingerprint from drawing_lifecycle_batches where workspace=? and scope=?')
        .all(workspace,scope) as {id:number;fingerprint:string}[];
      const observed = new Set(batches.map(batch=>batch.id));
      const approvalQuery = this.db.prepare(`select reason from drawing_lifecycle_scope_events
        where workspace=? and scope=? order by id desc limit 1`).pluck();
      const withdrawn = snapshots.filter(batch=>!observed.has(batch.id)
        && approvalQuery.get(workspace,`empty-closure:${batch.id}`)==='revoked').map(batch=>batch.id).sort((a,b)=>a-b);
      if (snapshots.some(batch=>!observed.has(batch.id) && !withdrawn.includes(batch.id))) {
        this.flagScope(workspace,scope,'已登记的批次缺少本次可信资料，待重新核对',time);
        return;
      }
      if (!order || !batches.length || new Set(batches.map(order)).size !== batches.length) {
        this.flagScope(workspace,scope,'无法确定批次业务顺序',time);
        return;
      }
      const ordered = [...batches].sort((a,b)=>order(a)-order(b));
      const stored = new Map(snapshots.map(snapshot=>[snapshot.id,snapshot.fingerprint]));
      const headIndex = ordered.findIndex(batch=>batch.id===head?.id);
      const changedHistory = headIndex >= 0 && ordered.slice(0,headIndex+1).some(batch=>stored.get(batch.id)!==batch.fingerprint);
      const drawingKey = (drawing:BatchDrawing)=>`${drawing.origin}:${drawing.id}`;
      const identities = new Map(ordered.flatMap(batch=>batch.drawings).map(drawing=>[drawingKey(drawing),drawing]));
      const manual = this.db.prepare(`select id,new_status as status from drawing_lifecycle_status_events
        where origin=? and record_id=? order by id desc limit 1`);
      const manuals = [...identities].sort(([a],[b])=>a.localeCompare(b)).map(([key,drawing])=>({
        key,decision:manual.get(drawing.origin,drawing.id) as {id:number;status:string}|undefined,
      }));
      const ruleVersion = 'v3-closeout-1';
      const input = {
        batches:ordered.map(batch=>({batchId:batch.id,name:batch.name,sequenceNumber:batch.sequenceNumber,
          businessDate:batch.businessDate,fingerprint:batch.fingerprint,emptyConfirmation:batch.emptyConfirmation,drawings:batch.drawings})),
        manual:manuals.filter(x=>x.decision),withdrawn,
      };
      const fingerprint = createHash('sha256').update(JSON.stringify([ruleVersion,input])).digest('hex');
      const previous = this.db.prepare(`select revision,fingerprint,applied,inputs from drawing_lifecycle_revisions
        where workspace=? and scope=? order by revision desc limit 1`).get(workspace,scope) as {revision:number;fingerprint:string;applied:number;inputs:string}|undefined;
      if (previous?.fingerprint===fingerprint) {
        if (head?.reason && !head.reason.startsWith('同一完整图号前缀') && !head.reason.startsWith('人工业务状态') && !head.reason.startsWith('历史证据修订')) {
          this.db.prepare('update drawing_lifecycle_heads set reason=null where workspace=? and scope=?').run(workspace,scope);
        }
        return;
      }
      const revision = (previous?.revision??0)+1;
      const previousInputs = previous ? (JSON.parse(previous.inputs) as typeof input).batches : [];
      const firstChanged = input.batches.find((batch,index)=>JSON.stringify(batch)!==JSON.stringify(previousInputs[index]));
      const recomputeFromBatch = firstChanged?.batchId ?? ordered.at(-1)!.id;
      const result = new Map<string,{drawing:BatchDrawing;active:boolean}>();
      const seen = new Set<string>();
      const events: Array<{drawing:BatchDrawing;kind:Kind;batch:VerifiedDrawingBatch;replacement?:BatchDrawing}> = [];
      let reason: string|null = null;
      let earlier: BatchDrawing[] = [];
      const mark = (drawing:BatchDrawing,kind:Kind,batch:VerifiedDrawingBatch,active:boolean,replacement?:BatchDrawing) => {
        const key = drawingKey(drawing);
        result.set(key,{drawing,active});
        if (active) seen.add(key);
        events.push({drawing,kind,batch,replacement});
      };
      for (const batch of ordered) {
        let conflict = false;
        for (const change of compareClosedBatches(earlier,batch.drawings)) {
          switch (change.kind) {
            case 'pending':
              for (const drawing of new Map([...change.previous,...change.current].map(d=>[drawingKey(d),d])).values()) {
                events.push({drawing,kind:'pending',batch});
              }
              reason = `同一完整图号前缀在批次「${batch.name}」有多个候选图号`;
              conflict = true;
              break;
            case 'appeared':
              mark(change.current,seen.has(drawingKey(change.current))?'restored':batch===ordered[0]?'baseline':'appeared',batch,true);
              break;
            case 'continued': mark(change.current,'continued',batch,true); break;
            case 'cancelled': mark(change.previous,'cancelled',batch,false); break;
            case 'replaced':
              mark(change.previous,'replaced',batch,false,change.current);
              mark(change.current,seen.has(drawingKey(change.current))?'restored':'appeared',batch,true);
          }
        }
        if (conflict) break;
        earlier = batch.drawings;
      }
      for (const {key,decision} of manuals) {
        const target = result.get(key);
        if (decision && target && (decision.status==='active')!==target.active) {
          reason ??= '人工业务状态与本次合格批次证据冲突';
        }
      }
      const correctedAppliedHistory = previous?.applied
        && ((changedHistory && headIndex===ordered.length-1) || (headIndex===-1 && head && withdrawn.includes(head.id)));
      const openCompensation = head?.reason?.startsWith('历史证据修订') && headIndex===ordered.length-1;
      if (!reason && (correctedAppliedHistory || openCompensation)
        && [...result.values()].some(({drawing,active})=>{
          const table = drawing.origin==='planned' ? 'drawing_numbers' : 'historical_drawing_numbers';
          const current = this.db.prepare(`select status from ${table} where id=? and deleted_at is null`).pluck().get(drawing.id);
          return current!==undefined && (current==='active')!==active;
        })) {
        reason = '历史证据修订涉及已应用的业务状态，需核对后处理';
      }
      const save = this.db.prepare(`insert into drawing_lifecycle_batches values (?,?,?,?,?)
        on conflict(workspace,scope,batch_id) do update set fingerprint=excluded.fingerprint,snapshot=excluded.snapshot`);
      for (const batch of ordered) save.run(workspace,scope,batch.id,batch.fingerprint,JSON.stringify(batch.drawings));
      this.db.prepare(`insert into drawing_lifecycle_revisions values(?,?,?,?,?,?,?,?)`)
        .run(workspace,scope,revision,fingerprint,ruleVersion,JSON.stringify({...input,recomputeFromBatch}),time,reason?0:1);
      const earlierTime = this.db.prepare(`select recorded_at from drawing_lifecycle_events
        where workspace=? and scope=? and origin=? and record_id=? and kind=? and batch_id=?
          and batch_name=? and business_date is ? and sequence_number is ?
          and replacement_origin is ? and replacement_id is ? order by id limit 1`);
      const add = this.db.prepare(`insert into drawing_lifecycle_events
        (workspace,scope,origin,record_id,kind,batch_id,batch_name,sequence_number,business_date,recorded_at,replacement_origin,replacement_id,revision)
        values (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const {drawing,kind,batch,replacement} of events) {
        const identity = [workspace,scope,drawing.origin,drawing.id,kind,batch.id,batch.name,batch.businessDate,
          batch.sequenceNumber,replacement?.origin??null,replacement?.id??null] as const;
        const recordedAt = earlierTime.pluck().get(...identity) ?? time;
        add.run(workspace,scope,drawing.origin,drawing.id,kind,batch.id,batch.name,batch.sequenceNumber,
          batch.businessDate,recordedAt,replacement?.origin??null,replacement?.id??null,revision);
      }
      if (!reason) for (const {drawing,active} of result.values()) this.writeStatus(drawing,active);
      this.db.prepare(`insert into drawing_lifecycle_heads values(?,?,?,?)
        on conflict(workspace,scope) do update set batch_id=excluded.batch_id,reason=excluded.reason`)
        .run(workspace,scope,ordered.at(-1)!.id,reason);
      if (reason) {
        this.reportIssue?.(reason);
        this.db.prepare('insert into drawing_lifecycle_scope_events(workspace,scope,reason,recorded_at) values (?,?,?,?)')
          .run(workspace,scope,reason,time);
      }
    }).immediate();
  }

  private isManualSuspension(drawing: BatchDrawing): boolean {
    const table = drawing.origin === 'planned' ? 'drawing_numbers' : 'historical_drawing_numbers';
    const business = this.db.prepare(`select status from ${table} where id=?`).pluck().get(drawing.id);
    if (business !== 'voided' && business !== 'inactive') return false;
    const manual = this.db.prepare(`select new_status as status,recorded_at as time
      from drawing_lifecycle_status_events where origin=? and record_id=? order by id desc limit 1`)
      .get(drawing.origin,drawing.id) as {status:string;time:string}|undefined;
    if (manual?.status === 'voided' || manual?.status === 'inactive') return true;
    if (drawing.origin === 'historical' && this.db.prepare('select 1 from drawing_lifecycle_scope_events where scope=?')
      .get(`drawing-first-use:historical:${drawing.id}`)) return false;
    // Unattributed legacy suspensions cannot safely be treated as automation-owned.
    return !this.db.prepare(`select 1 from drawing_lifecycle_events where origin=? and record_id=?
      and kind in ('cancelled','replaced') and instr(scope,'|v3:')>0 order by id desc limit 1`).get(drawing.origin,drawing.id);
  }

  revokeEmptyConfirmation(workspace:string,batchId:number,time:string) {
    return this.db.transaction(()=>{
      const key = `empty-closure:${batchId}`;
      const approval = this.db.prepare(`select reason from drawing_lifecycle_scope_events
        where workspace=? and scope=? order by id desc limit 1`).pluck().get(workspace,key);
      if (!approval || approval==='revoked') return false;
      this.db.prepare(`insert into drawing_lifecycle_scope_events(workspace,scope,reason,recorded_at)
        values(?,?,?,?)`).run(workspace,key,'revoked',time);
      const scopes = this.db.prepare('select scope from drawing_lifecycle_batches where workspace=? and batch_id=?')
        .pluck().all(workspace,batchId) as string[];
      for (const scope of scopes) this.flagScope(workspace,scope,'空批次结案已撤销，待重新核对',time);
      return true;
    }).immediate();
  }

  knownScopes(workspace: string, directory: string): string[] {
    const prefix = directory + '|slot:';
    return this.db.prepare(`select scope from drawing_lifecycle_heads
      where workspace=? and (scope=? or substr(scope,1,?)=? or substr(scope,1,?)=?)`)
      .pluck().all(workspace,directory,prefix.length,prefix,directory.length+4,directory+'|v3:') as string[];
  }

  recordPending(workspace: string, origin: BatchDrawing['origin'], id: number, reason: string, time: string): void {
    const scope = `drawing-pending:${origin}:${id}`;
    if ((this.pendingReason(origin,id,workspace) ?? '') === reason) return;
    this.db.prepare('insert into drawing_lifecycle_scope_events(workspace,scope,reason,recorded_at) values (?,?,?,?)')
      .run(workspace,scope,reason,time);
  }

  private pendingReason(origin: BatchDrawing['origin'], id: number, workspace?: string): string | undefined {
    return (this.db.prepare(`select reason from drawing_lifecycle_scope_events
      where scope=? and (? is null or workspace=?) order by id desc limit 1`)
      .pluck().get(`drawing-pending:${origin}:${id}`,workspace??null,workspace??null) as string | undefined) || undefined;
  }

  flagScope(workspace: string, scope: string, reason: string, time: string): void {
    this.reportIssue?.(reason);
    const changed = this.db.prepare(`update drawing_lifecycle_heads set reason=? where workspace=? and scope=?
      and reason is not ? and reason is not '已处理批次的文件清单发生变化'`).run(reason,workspace,scope,reason);
    if (!changed.changes) return;
    this.db.prepare('insert into drawing_lifecycle_scope_events(workspace,scope,reason,recorded_at) values (?,?,?,?)')
      .run(workspace,scope,reason,time);
  }

  private hasEarlierUse(workspace: string, scope: string, drawing: BatchDrawing): boolean {
    return Boolean(this.db.prepare(`select 1 from drawing_lifecycle_events
      where workspace=? and scope=? and origin=? and record_id=? and kind in ('replaced','cancelled') limit 1`)
      .get(workspace, scope, drawing.origin, drawing.id));
  }

  private writeStatus(drawing: BatchDrawing, active: boolean): boolean {
    const table = drawing.origin === 'planned' ? 'drawing_numbers' : 'historical_drawing_numbers';
    const next = active ? 'active' : drawing.origin === 'planned' ? 'voided' : 'inactive';
    return this.db.prepare(`update ${table} set status=? where id=? and deleted_at is null`).run(next, drawing.id).changes === 1;
  }

  recordManualStatus(workspace: string, origin: BatchDrawing['origin'], id: number, previous: string, next: string, time: string): void {
    if (previous === next) return;
    let actor = '本地用户';
    try { actor = userInfo().username || actor; } catch { /* Account lookup can be unavailable in a managed desktop. */ }
    this.db.prepare(`insert into drawing_lifecycle_status_events(workspace,origin,record_id,previous_status,new_status,recorded_at,actor,source,reason)
      values (?,?,?,?,?,?,?,?,?)`).run(workspace,origin,id,previous,next,time,actor,'drawing-library',next==='active'?'人工启用':'人工停用');
  }

  readState(origin: BatchDrawing['origin'], id: number, workspace: string) {
    const latest = this.db.prepare(`select e.kind,h.reason from drawing_lifecycle_events e
      join drawing_lifecycle_heads h on h.workspace=e.workspace and h.scope=e.scope
      where e.workspace=? and e.origin=? and e.record_id=? and e.kind<>'historical'
      and e.revision=coalesce((select max(r.revision) from drawing_lifecycle_revisions r where r.workspace=e.workspace and r.scope=e.scope and r.applied=1),0)
      order by e.id desc limit 1`).get(workspace,origin,id) as Pick<LifecycleEvent,'kind'|'reason'> | undefined;
    return this.summarize(latest,this.pendingReason(origin,id,workspace) || this.unappliedReason(origin,id,workspace) || this.manualConflict(origin,id,latest));
  }

  private manualConflict(origin:BatchDrawing['origin'],id:number,latest:Pick<LifecycleEvent,'kind'>|undefined) {
    if (!latest || latest.kind==='pending' || latest.kind==='historical') return undefined;
    const decision = this.db.prepare(`select new_status from drawing_lifecycle_status_events
      where origin=? and record_id=? order by id desc limit 1`).pluck().get(origin,id);
    const expectedActive = latest.kind!=='cancelled' && latest.kind!=='replaced';
    return decision!==undefined && (decision==='active')!==expectedActive
      ? '人工业务状态与已计算的图号使用记录冲突' : undefined;
  }

  private unappliedReason(origin:BatchDrawing['origin'],id:number,workspace?:string) {
    return this.db.prepare(`select h.reason from drawing_lifecycle_events e
      join drawing_lifecycle_heads h on h.workspace=e.workspace and h.scope=e.scope
      where e.origin=? and e.record_id=? and (? is null or e.workspace=?) and h.reason is not null
        and e.revision=(select max(r.revision) from drawing_lifecycle_revisions r
          where r.workspace=e.workspace and r.scope=e.scope and r.applied=0)
        and not exists(select 1 from drawing_lifecycle_revisions r
          where r.workspace=e.workspace and r.scope=e.scope and r.revision>e.revision)
      order by e.id desc limit 1`).pluck().get(origin,id,workspace??null,workspace??null) as string|undefined;
  }

  private summarize(latest: Pick<LifecycleEvent,'kind'|'reason'> | undefined, reason: string | undefined):
    { state: VersionStatus; judgmentStatus: JudgmentStatus; pendingReason?: string } {
    const pendingReason = reason || latest?.reason
      || (latest?.kind === 'pending' ? '该批次存在未解决的图号候选冲突' : undefined);
    if (pendingReason) return {state:null,judgmentStatus:'confirmation-required',pendingReason};
    const state = versionStatus(latest);
    return {state,judgmentStatus:state ? 'normal' : 'undetermined'};
  }

  read(origin: BatchDrawing['origin'], id: number, workspace?: string) {
    const events = this.db.prepare(`select e.kind,e.batch_id as batchId,e.batch_name as batchName,e.sequence_number as sequenceNumber,e.business_date as businessDate,e.recorded_at as recordedAt,
      (select b.id from drawing_lifecycle_batch_paths p join material_batches b
        on lower(replace(b.relative_path,'/',char(92)))=p.path where p.id=e.batch_id and p.workspace=e.workspace) as materialBatchId,
      e.replacement_origin as replacementOrigin,e.replacement_id as replacementId,h.reason,
      case e.replacement_origin when 'planned' then
        (select coalesce(deleted_full_code,full_code) from drawing_numbers where id=e.replacement_id)
      when 'historical' then
        (select coalesce(deleted_full_code,full_code) from historical_drawing_numbers where id=e.replacement_id)
      end as replacementCode
      from drawing_lifecycle_events e join drawing_lifecycle_heads h on h.workspace=e.workspace and h.scope=e.scope
      where origin=? and record_id=? and (? is null or e.workspace=?)
      and e.revision=coalesce((select max(r.revision) from drawing_lifecycle_revisions r where r.workspace=e.workspace and r.scope=e.scope and r.applied=1),0) order by e.id`).all(origin,id,workspace??null,workspace??null) as LifecycleEvent[];
    const latest = [...events].reverse().find(event => event.kind !== 'historical');
    const summary = this.summarize(latest,this.pendingReason(origin,id,workspace) || this.unappliedReason(origin,id,workspace) || this.manualConflict(origin,id,latest));
    const bySequence = events.every(event => event.sequenceNumber !== null);
    const byDate = events.every(event => event.businessDate !== null);
    if (bySequence || byDate) {
      const rank = (event: LifecycleEvent) => bySequence ? event.sequenceNumber! : Date.parse(event.businessDate!);
      events.sort((a,b)=>rank(a)-rank(b));
    }
    const systemEvents = this.db.prepare(`select id, previous_status as previousStatus, new_status as newStatus, recorded_at as recordedAt, actor, source, reason
      from drawing_lifecycle_status_events where origin=? and record_id=? and (? is null or workspace=?) order by id`)
      .all(origin,id,workspace??null,workspace??null) as {id:number;previousStatus:string;newStatus:string;recordedAt:string;actor:string|null;source:string|null;reason:string|null}[];
    const anomalies = this.db.prepare(`select a.id, a.reason, a.recorded_at as recordedAt
      from drawing_lifecycle_scope_events a where (? is null or a.workspace=?) and exists (
        select 1 from drawing_lifecycle_events e
        where e.workspace=a.workspace and e.scope=a.scope and e.origin=? and e.record_id=?
      ) order by a.id`).all(workspace??null,workspace??null,origin,id) as {id:number;reason:string;recordedAt:string}[];
    return { ...summary, latest, events, systemEvents, anomalies };
  }
}
