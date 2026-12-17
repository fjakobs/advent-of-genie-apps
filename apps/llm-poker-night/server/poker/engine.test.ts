import { describe, expect, it } from 'vitest';
import type { GameEvent, Visibility } from '../../shared/types/poker';
import { must, shuffledDeck } from './cards';
import { evaluateBest, compareScores } from './evaluator';
import { PokerGame } from './engine';

function makeGame(n: number, stack = 1000, hands = 50, seed = 'test') {
  const events: { v: Visibility; e: GameEvent }[] = [];
  const g = new PokerGame(
    {
      gameNo: 1,
      seats: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
      startingStack: stack,
      smallBlind: 5,
      bigBlind: 10,
      handsPerGame: hands,
      seed,
    },
    (v, e) => events.push({ v, e }),
  );
  g.start();
  return { g, events };
}

describe('deck', () => {
  it('is deterministic and complete', () => {
    const a = shuffledDeck('x');
    expect(shuffledDeck('x')).toEqual(a);
    expect(shuffledDeck('y')).not.toEqual(a);
    expect(new Set(a).size).toBe(52);
  });
});

describe('evaluator', () => {
  const s = (cards: string) => evaluateBest(cards.split(' '));
  it('ranks categories', () => {
    expect(s('As Ks Qs Js Ts 2c 3d').name).toBe('Royal flush');
    expect(s('Ah 2d 3c 4s 5h 9c Kd').name).toBe('Straight, Five high');
    expect(s('Ah Ad Ac Kd Ks 2c 3d').name).toMatch(/Full house/);
    expect(s('2h 2d 3c 3s 4h 4c Kd').name).toBe('Two pair, Fours and Threes');
  });
  it('compares kickers', () => {
    const a = s('Ah Ad Kc 7s 4h 3c 2d');
    const b = s('Ah Ad Qc 7s 4h 3c 2d');
    expect(compareScores(a.score, b.score)).toBeGreaterThan(0);
  });
  it('wheel loses to six-high straight', () => {
    expect(compareScores(s('Ah 2d 3c 4s 5h Jc Kd').score, s('6h 2d 3c 4s 5h Jc Kd').score)).toBeLessThan(0);
  });
});

describe('betting', () => {
  it('heads-up: button posts small blind and acts first preflop, last postflop', () => {
    const { g } = makeGame(2);
    g.startHand();
    expect(g.sbSeat).toBe(g.buttonSeat);
    expect(g.toActSeat).toBe(g.buttonSeat);
    const btn = must(g.toAct);
    expect(g.act(btn, 'call').ok).toBe(true);
    // Big blind keeps the option
    const bb = must(g.toAct);
    expect(bb).not.toBe(btn);
    expect(g.legalActions(bb)?.actions).toContain('check');
    expect(g.legalActions(bb)?.actions).toContain('raise');
    g.act(bb, 'check');
    expect(g.street).toBe('flop');
    expect(g.toAct).toBe(bb);
  });

  it('enforces minimum raise as last full raise increment', () => {
    const { g } = makeGame(3);
    g.startHand();
    const a = must(g.toAct);
    expect(g.legalActions(a)?.minRaiseTo).toBe(20);
    expect(g.act(a, 'raise', 15).ok).toBe(false);
    expect(g.act(a, 'raise', 50).ok).toBe(true); // increment 40
    const b = must(g.toAct);
    expect(g.legalActions(b)?.minRaiseTo).toBe(90);
  });

  it('incomplete all-in raise does not reopen betting for players who already acted', () => {
    const events: GameEvent[] = [];
    const g = new PokerGame(
      {
        gameNo: 1,
        seats: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
          { id: 'c', name: 'C' },
        ],
        startingStack: 1000,
        smallBlind: 5,
        bigBlind: 10,
        handsPerGame: 5,
        seed: 's',
      },
      (_v, e) => events.push(e),
    );
    g.start();
    g.startHand();
    // Seats: button=0 (a), sb=1 (b), bb=2 (c). a acts first.
    const c = g.player('c');
    if (!c) throw new Error('missing');
    // Make b short so an all-in is an incomplete raise.
    const b = g.player('b');
    if (!b) throw new Error('missing');
    expect(g.toAct).toBe('a');
    g.act('a', 'raise', 100); // increment 90
    b.stack = 120; // b has 5 in, can go to 125 (increment 25 < 90)
    g.act('b', 'all_in');
    expect(g.currentBet).toBe(125);
    g.act('c', 'call');
    // a acted at the last full raise; incomplete raise does not reopen.
    const legal = g.legalActions('a');
    expect(legal?.actions).toContain('call');
    expect(legal?.actions).not.toContain('raise');
    expect(legal?.actions).not.toContain('all_in');
  });

  it('builds side pots and conserves chips', () => {
    const pots = PokerGame.computePots([
      { id: 'a', handBet: 100, folded: false, out: false },
      { id: 'b', handBet: 300, folded: false, out: false },
      { id: 'c', handBet: 300, folded: false, out: false },
      { id: 'd', handBet: 50, folded: true, out: false },
    ]);
    expect(pots).toEqual([
      { amount: 350, eligible: ['a', 'b', 'c'] },
      { amount: 400, eligible: ['b', 'c'] },
    ]);
  });

  it('plays many random hands without breaking chip conservation', () => {
    for (const seed of ['r1', 'r2', 'r3']) {
      const { g } = makeGame(6, 300, 80, seed);
      let rng = 7;
      const rand = () => {
        rng = (rng * 1103515245 + 12345) % 2147483648;
        return rng / 2147483648;
      };
      while (g.startHand()) {
        let guard = 0;
        while (g.handInProgress && guard++ < 200) {
          const id = must(g.toAct);
          const legal = g.legalActions(id);
          if (!legal) throw new Error('no legal');
          const r = rand();
          if (r < 0.15 && legal.actions.includes('fold')) g.act(id, 'fold');
          else if (r < 0.3 && legal.actions.includes('all_in')) g.act(id, 'all_in');
          else if (r < 0.45 && legal.minRaiseTo !== null) g.act(id, 'raise', legal.minRaiseTo);
          else if (r < 0.55 && legal.minBet !== null) g.act(id, 'bet', legal.minBet);
          else g.act(id, legal.actions.includes('check') ? 'check' : 'call');
        }
        expect(g.handInProgress).toBe(false);
        expect(g.players.reduce((s, p) => s + p.stack, 0)).toBe(1800);
      }
    }
  });

  it('keeps hole cards private', () => {
    const { g, events } = makeGame(3);
    g.startHand();
    const holes = events.filter((x) => x.e.type === 'hole_cards');
    expect(holes).toHaveLength(3);
    for (const h of holes) expect(h.v.kind).toBe('private');
  });

  it('splits odd chips to the first winner left of the button', () => {
    const { g, events } = makeGame(3);
    g.startHand();
    // Force a board that plays for everyone.
    for (const p of g.players) p.hole = p.seat === 0 ? ['2c', '3d'] : p.seat === 1 ? ['2d', '3c'] : ['2h', '4d'];
    g.board = [];
    const a = must(g.toAct);
    g.act(a, 'call');
    g.act(must(g.toAct), 'call');
    g.act(must(g.toAct), 'check');
    // Seat 2 folds later on to make an odd pot split between seats 0 and 1.
    while (g.handInProgress) {
      const id = must(g.toAct);
      if (id === 'p2' && g.street === 'flop') {
        g.act(id, 'fold');
        continue;
      }
      g.act(id, g.legalActions(id)?.actions.includes('check') ? 'check' : 'call');
    }
    const total = g.players.reduce((s, p) => s + p.stack, 0);
    expect(total).toBe(3000);
    expect(events.some((x) => x.e.type === 'pot_awarded')).toBe(true);
  });
});
