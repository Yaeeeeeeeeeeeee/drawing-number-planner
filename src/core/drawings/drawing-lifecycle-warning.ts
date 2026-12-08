import type { PlannerDatabase } from '../../db/database.js';
import { DrawingLifecycleStore } from './drawing-lifecycle-store.js';

export function drawingLifecycleWarning(db: PlannerDatabase, origin: 'planned' | 'historical', id: number, status: string): string | null {
  const { latest } = new DrawingLifecycleStore(db).read(origin, id);
  if (latest?.kind === 'replaced') return '图号已被替代，请核对本次引用';
  if (latest?.kind === 'cancelled') return '图号已取消使用，请核对本次引用';
  if (origin === 'historical' && status === 'inactive' && !latest && db.prepare(`select 1 from drawing_lifecycle_scope_events
    where scope=? and not exists (select 1 from drawing_lifecycle_status_events where origin='historical' and record_id=?)`)
    .get(`drawing-first-use:historical:${id}`, id)) return '图号尚待有效03定稿启用，请核对本次引用';
  if (status === 'voided' || status === 'inactive') return '图号已停用，请核对本次引用';
  return null;
}
