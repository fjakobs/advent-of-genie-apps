import { describe, it, expect } from 'vitest';
import { computeDraw } from './draw';

function validate(
  participantIds: string[],
  exclusions: Array<{ giverId: string; receiverId: string }>,
  assignments: Array<{ giverId: string; receiverId: string }>
) {
  // Every giver appears exactly once.
  expect(assignments.map((a) => a.giverId).sort()).toEqual(participantIds.slice().sort());
  // Every receiver appears exactly once (everyone receives exactly one gift).
  expect(assignments.map((a) => a.receiverId).sort()).toEqual(participantIds.slice().sort());
  for (const a of assignments) {
    expect(a.giverId).not.toBe(a.receiverId); // no self-assignment
    for (const ex of exclusions) {
      expect(a.giverId === ex.giverId && a.receiverId === ex.receiverId).toBe(false);
    }
  }
}

describe('computeDraw', () => {
  it('fails with fewer than 2 participants', () => {
    expect(computeDraw({ participantIds: ['a'], exclusions: [] }).ok).toBe(false);
  });

  it('produces a valid derangement for a simple group', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    for (let i = 0; i < 50; i++) {
      const res = computeDraw({ participantIds: ids, exclusions: [] });
      expect(res.ok).toBe(true);
      if (res.ok) validate(ids, [], res.assignments);
    }
  });

  it('respects mutual exclusions (partners)', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const exclusions = [
      { giverId: 'a', receiverId: 'b' },
      { giverId: 'b', receiverId: 'a' },
    ];
    for (let i = 0; i < 50; i++) {
      const res = computeDraw({ participantIds: ids, exclusions });
      expect(res.ok).toBe(true);
      if (res.ok) validate(ids, exclusions, res.assignments);
    }
  });

  it('detects impossible constraints', () => {
    // 2 people who both exclude each other -> impossible.
    const res = computeDraw({
      participantIds: ['a', 'b'],
      exclusions: [
        { giverId: 'a', receiverId: 'b' },
        { giverId: 'b', receiverId: 'a' },
      ],
    });
    expect(res.ok).toBe(false);
  });

  it('solves a tightly constrained but possible case', () => {
    // 3 people in a forced cycle a->b->c->a
    const ids = ['a', 'b', 'c'];
    const exclusions = [
      { giverId: 'a', receiverId: 'c' },
      { giverId: 'b', receiverId: 'a' },
      { giverId: 'c', receiverId: 'b' },
    ];
    const res = computeDraw({ participantIds: ids, exclusions });
    expect(res.ok).toBe(true);
    if (res.ok) {
      validate(ids, exclusions, res.assignments);
      // Only valid solution is the cycle a->b, b->c, c->a
      const map = new Map(res.assignments.map((a) => [a.giverId, a.receiverId]));
      expect(map.get('a')).toBe('b');
      expect(map.get('b')).toBe('c');
      expect(map.get('c')).toBe('a');
    }
  });
});
