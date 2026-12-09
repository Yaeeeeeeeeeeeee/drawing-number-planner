import type { PlannerDatabase } from '../../db/database.js';
import { DrawingLifecycleStore } from './drawing-lifecycle-store.js';

export function isHistoricalDrawingAwaitingFirstUse(db: PlannerDatabase, id: number, status: string): boolean {
  return status === 'inactive' && Boolean(db.prepare(`select 1 from drawing_lifecycle_scope_events
    where scope=? and not exists (select 1 from drawing_lifecycle_status_events where origin='historical' and record_id=?)
    and not exists (select 1 from drawing_lifecycle_events where origin='historical' and record_id=? and kind<>'pending'
      and (revision=0 or exists (select 1 from drawing_lifecycle_revisions r
        where r.workspace=drawing_lifecycle_events.workspace and r.scope=drawing_lifecycle_events.scope
          and r.revision=drawing_lifecycle_events.revision and r.applied=1)))`)
    .get(`drawing-first-use:historical:${id}`, id, id));
}

export function drawingLifecycleWarning(db: PlannerDatabase, origin: 'planned' | 'historical', id: number, status: string): string | null {
  const { latest } = new DrawingLifecycleStore(db).read(origin, id);
  if (latest?.kind === 'replaced') return '图号已被替代，请核对本次引用';
  if (latest?.kind === 'cancelled') return '图号已取消使用，请核对本次引用';
  if (origin === 'historical' && isHistoricalDrawingAwaitingFirstUse(db,id,status)) return '图号尚待有效03定稿启用，请核对本次引用';
  if (status === 'voided' || status === 'inactive') return '图号已停用，请核对本次引用';
  return null;
}
