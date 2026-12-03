/** A drawing with verified identity in a complete, ordered 03 batch snapshot. */
export interface BatchDrawing {
  id: number;
  origin: 'planned' | 'historical';
  productId: number;
  appearanceVersionId: number;
  mainCategoryId: number;
  projectItemId: number;
  colorCode: string;
}

export type BatchDrawingChange =
  | { kind: 'continued' | 'appeared'; current: BatchDrawing }
  | { kind: 'replaced'; previous: BatchDrawing; current: BatchDrawing }
  | { kind: 'cancelled'; previous: BatchDrawing }
  | { kind: 'pending'; previous: BatchDrawing[]; current: BatchDrawing[] };

function groupBySlot(drawings: readonly BatchDrawing[]): Map<string, BatchDrawing[]> {
  const slots = new Map<string, Map<string, BatchDrawing>>();
  for (const drawing of drawings) {
    const slot = [drawing.productId, drawing.appearanceVersionId, drawing.mainCategoryId, drawing.projectItemId].join(':');
    const candidates = slots.get(slot) ?? new Map<string, BatchDrawing>();
    candidates.set(`${drawing.origin}:${drawing.id}:${drawing.colorCode}`, drawing);
    slots.set(slot, candidates);
  }
  return new Map([...slots].map(([slot, candidates]) => [slot, [...candidates.values()]]));
}

/** Compares verified snapshots without persisting events or changing business status. */
export function compareClosedBatches(
  previous: readonly BatchDrawing[],
  current: readonly BatchDrawing[],
): BatchDrawingChange[] {
  const before = groupBySlot(previous);
  const after = groupBySlot(current);
  const changes: BatchDrawingChange[] = [];
  for (const slot of new Set([...before.keys(), ...after.keys()])) {
    const oldDrawings = before.get(slot) ?? [];
    const newDrawings = after.get(slot) ?? [];
    const [oldDrawing] = oldDrawings;
    const [newDrawing] = newDrawings;

    if (oldDrawings.length > 1 || newDrawings.length > 1
      || (oldDrawing && newDrawing && oldDrawing.colorCode !== newDrawing.colorCode)) {
      changes.push({ kind: 'pending', previous: oldDrawings, current: newDrawings });
    } else if (!oldDrawing) {
      changes.push({ kind: 'appeared', current: newDrawing });
    } else if (!newDrawing) {
      changes.push({ kind: 'cancelled', previous: oldDrawing });
    } else if (oldDrawing.origin === newDrawing.origin && oldDrawing.id === newDrawing.id) {
      changes.push({ kind: 'continued', current: newDrawing });
    } else {
      changes.push({ kind: 'replaced', previous: oldDrawing, current: newDrawing });
    }
  }
  return changes;
}
