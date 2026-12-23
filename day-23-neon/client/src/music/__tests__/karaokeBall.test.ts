import { describe, expect, it } from 'vitest';
import { ballAt, HOP_SEC } from '../../pages/caroloke/karaokeBall';

const note = (id: string, startSec: number) => ({ id, startSec });
const notes = [note('a', 1), note('b', 2), note('c', 2.5)];

describe('karaoke star', () => {
  it('waits on the first note before the line starts', () => {
    expect(ballAt(notes, 0, false)).toMatchObject({ from: 'a', to: 'a', landed: -1 });
  });
  it('sits on a note, then hops so it lands as the next note starts', () => {
    expect(ballAt(notes, 1.2, false)).toMatchObject({ from: 'a', to: 'b', p: 0, landed: 0 });
    expect(ballAt(notes, 2 - HOP_SEC / 2, false)?.p).toBeCloseTo(0.5, 5);
    expect(ballAt(notes, 2, false)).toMatchObject({ from: 'b', to: 'c', landed: 1 });
  });
  it('makes short hops between quick notes', () => {
    // 0.5 s apart: the hop takes 0.3 s and starts at 2.2.
    expect(ballAt(notes, 2.2, false)?.p).toBeCloseTo(0, 5);
    expect(ballAt(notes, 2.35, false)?.p).toBeCloseTo(0.5, 5);
  });
  it('rests on the last note, and jumps without an arc for reduced motion', () => {
    expect(ballAt(notes, 9, false)).toMatchObject({ from: 'c', to: 'c', landed: 2 });
    expect(ballAt(notes, 1.9, true)).toMatchObject({ from: 'a', to: 'a', p: 0 });
  });
});
