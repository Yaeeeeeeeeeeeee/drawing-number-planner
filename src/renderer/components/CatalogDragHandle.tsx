import { useEffect, useRef } from 'react';
import { GripVertical } from 'lucide-react';

export function CatalogDragHandle({id, label, disabled, move}: {
  id: string; label: string; disabled: boolean;
  move(target: string, after: boolean): void;
}) {
  const gesture = useRef<{pointer: number; x: number; y: number; ready: boolean; timer?: number} | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const clearTarget = () => {
    target.current?.removeAttribute('data-order-insert');
    target.current = null;
  };
  const reset = () => {
    window.clearTimeout(gesture.current?.timer);
    gesture.current = null;
    clearTarget();
  };
  useEffect(() => reset, []);
  const scope = (button: HTMLElement) => button.closest('[data-order-scope]')?.getAttribute('data-order-scope');
  const findRow = (button: HTMLElement, x: number, y: number) => {
    const row = document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-order-key]');
    return row && scope(button) === scope(row) && row.dataset.orderKey !== id ? row : null;
  };
  return <button type="button" className="catalog-order-handle" disabled={disabled}
    aria-label={`调整排序 ${label}`} title="拖动排序，触屏长按，键盘使用上下方向键"
    onKeyDown={event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const key = event.currentTarget.closest('[data-order-key]');
      const group = scope(event.currentTarget);
      const rows = [...document.querySelectorAll<HTMLElement>('[data-order-key]')].filter(row => scope(row) === group);
      const after = event.key === 'ArrowDown';
      const neighbor = rows[rows.indexOf(key as HTMLElement) + (after ? 1 : -1)];
      if (neighbor?.dataset.orderKey !== undefined) { event.preventDefault(); move(neighbor.dataset.orderKey,after); }
    }}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      const state = { pointer:event.pointerId, x:event.clientX, y:event.clientY, ready:event.pointerType !== 'touch' };
      gesture.current = state;
      if (!state.ready) gesture.current.timer = window.setTimeout(() => {state.ready = true;},300);
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const state = gesture.current;
      if (!state || state.pointer !== event.pointerId) return;
      if (!state.ready) {
        if (Math.hypot(event.clientX-state.x,event.clientY-state.y)>8) reset();
        return;
      }
      clearTarget();
      const row = findRow(event.currentTarget,event.clientX,event.clientY);
      if (row) {
        const box = row.getBoundingClientRect();
        row.dataset.orderInsert = event.clientY > box.top + box.height / 2 ? 'after' : 'before';
        target.current = row;
      }
    }}
    onPointerUp={event => {
      if (gesture.current?.ready && target.current?.dataset.orderKey !== undefined)
        move(target.current.dataset.orderKey,target.current.dataset.orderInsert === 'after');
      reset();
    }}
    onPointerCancel={reset} onLostPointerCapture={reset}><GripVertical size={16} aria-hidden="true"/></button>;
}
