import { describe, expect, it } from 'vitest';
import { compareClosedBatches, type BatchDrawing } from '../../src/core/drawings/drawing-lifecycle-comparison';

function drawing(id: number, projectItemId = 1, colorCode = '0', origin: BatchDrawing['origin'] = 'planned'): BatchDrawing {
  return { id, origin, productId: 1, appearanceVersionId: 1, mainCategoryId: 1, projectItemId, colorCode };
}

describe('closed batch lifecycle comparison', () => {
  it('separates continuation, replacement, cancellation, and newly used drawings', () => {
    const a = drawing(1), b = drawing(1, 1, '0', 'historical');
    const retained = drawing(2, 2), removed = drawing(3, 3), added = drawing(4, 4);
    expect(compareClosedBatches([a, retained, removed], [b, retained, added])).toEqual([
      { kind: 'replaced', previous: a, current: b },
      { kind: 'continued', current: retained },
      { kind: 'cancelled', previous: removed },
      { kind: 'appeared', current: added },
    ]);
  });

  it('allows a previously replaced drawing to take the slot again', () => {
    const a = drawing(1), b = drawing(2);
    expect(compareClosedBatches([b], [a])).toEqual([{ kind: 'replaced', previous: b, current: a }]);
  });

  it('does not choose a color or ambiguous candidate and continues other slots', () => {
    const a = drawing(1), b = drawing(2), c = drawing(3, 1, '1');
    const removed = drawing(4, 2);
    expect(compareClosedBatches([a, removed], [b, c])).toEqual([
      { kind: 'pending', previous: [a], current: [b, c] },
      { kind: 'cancelled', previous: removed },
    ]);
    expect(compareClosedBatches([a], [c])).toEqual([{ kind: 'pending', previous: [a], current: [c] }]);
  });

  it('counts repeated files for the same drawing only once', () => {
    const a = drawing(1);
    expect(compareClosedBatches([a, a], [a])).toEqual([{ kind: 'continued', current: a }]);
  });
});
