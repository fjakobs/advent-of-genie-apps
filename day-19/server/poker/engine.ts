/**
 * Deterministic no-limit Texas Hold'em engine. The single authority on game state and outcomes.
 * Emits every state change as an event with an explicit visibility, so observation layers never
 * have to filter a privileged view.
 */
import type { ActionType, Card, GameEvent, PotInfo, Street, Visibility } from '../../shared/types/poker';
import { must, shuffledDeck } from './cards';
import { compareScores, evaluateBest, type HandValue } from './evaluator';

export interface EnginePlayer {
  id: string;
  name: string;
  seat: number;
  stack: number;
  hole: Card[];
  roundBet: number;
  handBet: number;
  folded: boolean;
  allIn: boolean;
  out: boolean;
  acted: boolean;
  actedAtCounter: number;
  lastAction: string | null;
}

export interface LegalActions {
  actions: ActionType[];
  toCall: number;
  /** Bet: total committed this round after the bet. */
  minBet: number | null;
  maxBet: number | null;
  /** Raise: total committed this round after the raise ("raise to"). */
  minRaiseTo: number | null;
  maxRaiseTo: number | null;
  /** Total round commitment if the player goes all-in. */
  allInTotal: number;
}

export interface GameOptions {
  gameNo: number;
  seats: { id: string; name: string }[];
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
  handsPerGame: number;
  seed: string;
}

export type Emit = (visibility: Visibility, event: GameEvent) => void;

export type ActResult = { ok: true } | { ok: false; reason: string };

const PUBLIC: Visibility = { kind: 'public' };
const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];

export class PokerGame {
  readonly players: EnginePlayer[];
  readonly opts: GameOptions;
  handNo = 0;
  buttonSeat = -1;
  sbSeat = -1;
  bbSeat = -1;
  street: Street = 'preflop';
  board: Card[] = [];
  private deck: Card[] = [];
  currentBet = 0;
  minRaiseInc = 0;
  private raiseCounter = 0;
  toActSeat: number | null = null;
  handInProgress = false;
  gameOver = false;
  private eliminatedCount = 0;
  readonly totalChips: number;

  constructor(opts: GameOptions, private readonly emit: Emit) {
    if (opts.seats.length < 2 || opts.seats.length > 6) throw new Error('A game needs 2 to 6 players');
    if (!(opts.smallBlind > 0 && opts.bigBlind >= opts.smallBlind)) throw new Error('Invalid blinds');
    this.opts = opts;
    this.players = opts.seats.map((s, seat) => ({
      id: s.id,
      name: s.name,
      seat,
      stack: opts.startingStack,
      hole: [],
      roundBet: 0,
      handBet: 0,
      folded: false,
      allIn: false,
      out: false,
      acted: false,
      actedAtCounter: 0,
      lastAction: null,
    }));
    this.totalChips = opts.startingStack * opts.seats.length;
  }

  start() {
    this.emit(PUBLIC, {
      type: 'game_start',
      gameNo: this.opts.gameNo,
      seats: this.players.map((p) => ({ seat: p.seat, participantId: p.id, name: p.name, stack: p.stack })),
      smallBlind: this.opts.smallBlind,
      bigBlind: this.opts.bigBlind,
      handsPerGame: this.opts.handsPerGame,
      seed: this.opts.seed,
    });
  }

  /* ---------------- helpers ---------------- */

  player(id: string): EnginePlayer | undefined {
    return this.players.find((p) => p.id === id);
  }
  private bySeat(seat: number): EnginePlayer {
    const p = this.players[seat];
    if (!p) throw new Error(`No seat ${seat}`);
    return p;
  }
  private alive(): EnginePlayer[] {
    return this.players.filter((p) => !p.out);
  }
  private inHand(): EnginePlayer[] {
    return this.players.filter((p) => !p.out && !p.folded);
  }
  private canAct(p: EnginePlayer) {
    return !p.out && !p.folded && !p.allIn;
  }
  private needsAction(p: EnginePlayer) {
    return this.canAct(p) && (!p.acted || p.roundBet < this.currentBet);
  }
  /** Next seat clockwise after `seat` (exclusive) satisfying `pred`. */
  private nextSeat(seat: number, pred: (p: EnginePlayer) => boolean): number | null {
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const s = (((seat + k) % n) + n) % n;
      if (pred(this.bySeat(s))) return s;
    }
    return null;
  }
  pot(): number {
    return this.players.reduce((sum, p) => sum + p.handBet, 0);
  }
  get toAct(): string | null {
    return this.toActSeat === null ? null : this.bySeat(this.toActSeat).id;
  }
  handsRemaining(): number {
    return Math.max(0, this.opts.handsPerGame - this.handNo);
  }

  /* ---------------- hand lifecycle ---------------- */

  /** Starts the next hand. Returns false if the game is over. */
  startHand(): boolean {
    if (this.gameOver) return false;
    if (this.alive().length < 2 || this.handNo >= this.opts.handsPerGame) {
      this.gameOver = true;
      return false;
    }
    this.handNo += 1;
    this.board = [];
    this.deck = shuffledDeck(`${this.opts.seed}:hand:${this.handNo}`);
    for (const p of this.players) {
      p.hole = [];
      p.roundBet = 0;
      p.handBet = 0;
      p.folded = p.out;
      p.allIn = false;
      p.acted = false;
      p.actedAtCounter = 0;
      p.lastAction = null;
    }
    // Button moves to the next player still in the game.
    const btn = this.nextSeat(this.buttonSeat, (p) => !p.out);
    if (btn === null) throw new Error('No button');
    this.buttonSeat = btn;
    const headsUp = this.alive().length === 2;
    if (headsUp) {
      this.sbSeat = btn;
      this.bbSeat = must(this.nextSeat(btn, (p) => !p.out));
    } else {
      this.sbSeat = must(this.nextSeat(btn, (p) => !p.out));
      this.bbSeat = must(this.nextSeat(this.sbSeat, (p) => !p.out));
    }
    this.street = 'preflop';
    this.handInProgress = true;
    const stacks: Record<string, number> = {};
    for (const p of this.players) stacks[p.id] = p.stack;
    this.emit(PUBLIC, { type: 'hand_start', handNo: this.handNo, buttonSeat: btn, sbSeat: this.sbSeat, bbSeat: this.bbSeat, stacks });

    // Deal two hole cards each, one at a time starting left of the button.
    const order: EnginePlayer[] = [];
    let s = btn;
    for (let i = 0; i < this.alive().length; i++) {
      s = must(this.nextSeat(s, (p) => !p.out));
      order.push(this.bySeat(s));
    }
    for (let round = 0; round < 2; round++) for (const p of order) p.hole.push(this.draw());
    for (const p of order) {
      this.emit({ kind: 'private', to: p.id }, { type: 'hole_cards', handNo: this.handNo, participantId: p.id, cards: [...p.hole] });
    }

    // Blinds
    this.currentBet = 0;
    this.raiseCounter = 0;
    this.minRaiseInc = this.opts.bigBlind;
    this.postBlind(this.bySeat(this.sbSeat), this.opts.smallBlind, 'small');
    this.postBlind(this.bySeat(this.bbSeat), this.opts.bigBlind, 'big');
    this.currentBet = Math.max(this.opts.bigBlind, this.bySeat(this.sbSeat).roundBet);

    this.toActSeat = this.nextSeat(this.bbSeat, (p) => this.needsAction(p));
    if (this.toActSeat === null) this.finishBettingRound();
    return true;
  }

  private draw(): Card {
    const c = this.deck.shift();
    if (!c) throw new Error('Deck exhausted');
    return c;
  }

  private postBlind(p: EnginePlayer, amount: number, blind: 'small' | 'big') {
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.roundBet += a;
    p.handBet += a;
    if (p.stack === 0) p.allIn = true;
    this.emit(PUBLIC, { type: 'blind', handNo: this.handNo, participantId: p.id, blind, amount: a, allIn: p.allIn });
  }

  /* ---------------- actions ---------------- */

  legalActions(id: string): LegalActions | null {
    const p = this.player(id);
    if (!p || !this.handInProgress || this.toAct !== id) return null;
    const toCall = Math.max(0, this.currentBet - p.roundBet);
    const canRaise = !p.acted || p.actedAtCounter < this.raiseCounter;
    const allInTotal = p.roundBet + p.stack;
    const actions: ActionType[] = ['fold'];
    let minBet: number | null = null;
    let maxBet: number | null = null;
    let minRaiseTo: number | null = null;
    let maxRaiseTo: number | null = null;
    if (toCall === 0) actions.push('check');
    else actions.push('call');
    if (this.currentBet === 0 && p.stack > this.opts.bigBlind) {
      actions.push('bet');
      minBet = this.opts.bigBlind;
      maxBet = p.stack;
    }
    if (this.currentBet > 0 && canRaise && p.stack > toCall) {
      const min = this.currentBet + this.minRaiseInc;
      if (allInTotal > min) {
        actions.push('raise');
        minRaiseTo = min;
        maxRaiseTo = allInTotal;
      }
    }
    if (p.stack > 0 && (canRaise || p.stack <= toCall)) actions.push('all_in');
    return { actions, toCall: Math.min(toCall, p.stack), minBet, maxBet, minRaiseTo, maxRaiseTo, allInTotal };
  }

  act(id: string, action: ActionType, amount?: number, fallback: string | null = null): ActResult {
    if (!this.handInProgress) return { ok: false, reason: 'No hand is in progress.' };
    if (this.toAct !== id) return { ok: false, reason: 'It is not your turn.' };
    const legal = this.legalActions(id);
    const p = this.player(id);
    if (!legal || !p) return { ok: false, reason: 'It is not your turn.' };
    if (!legal.actions.includes(action)) {
      return { ok: false, reason: `"${action}" is not legal now. Legal actions: ${legal.actions.join(', ')}.` };
    }
    let total = p.roundBet;
    if (action === 'bet' || action === 'raise') {
      if (amount === undefined || !Number.isFinite(amount) || !Number.isInteger(amount)) {
        return { ok: false, reason: `"${action}" needs an integer amount: your total chips committed this betting round after the action.` };
      }
      const lo = action === 'bet' ? must(legal.minBet) : must(legal.minRaiseTo);
      const hi = action === 'bet' ? must(legal.maxBet) : must(legal.maxRaiseTo);
      if (amount < lo || amount > hi) {
        return { ok: false, reason: `${action} amount must be between ${lo} and ${hi} (total committed this round). You sent ${amount}.` };
      }
      total = amount;
    } else if (action === 'call') {
      total = p.roundBet + Math.min(this.currentBet - p.roundBet, p.stack);
    } else if (action === 'all_in') {
      total = p.roundBet + p.stack;
    }

    const before = p.roundBet;
    if (action === 'fold') {
      p.folded = true;
    } else if (total > before) {
      const add = total - before;
      p.stack -= add;
      p.roundBet = total;
      p.handBet += add;
      if (p.stack === 0) p.allIn = true;
      if (total > this.currentBet) {
        const inc = total - this.currentBet;
        if (inc >= this.minRaiseInc) {
          this.minRaiseInc = inc;
          this.raiseCounter += 1;
        }
        this.currentBet = total;
      }
    }
    p.acted = true;
    p.actedAtCounter = this.raiseCounter;
    p.lastAction = action;

    this.emit(PUBLIC, {
      type: 'action',
      handNo: this.handNo,
      street: this.street,
      participantId: p.id,
      action,
      chipsAdded: p.roundBet - before,
      roundTotal: p.roundBet,
      allIn: p.allIn,
      stackAfter: p.stack,
      potAfter: this.pot(),
      fallback,
    });

    if (this.inHand().length === 1) {
      this.toActSeat = null;
      this.endHand();
      return { ok: true };
    }
    this.toActSeat = this.nextSeat(p.seat, (q) => this.needsAction(q));
    if (this.toActSeat === null) this.finishBettingRound();
    return { ok: true };
  }

  private finishBettingRound() {
    this.toActSeat = null;
    for (;;) {
      const idx = STREETS.indexOf(this.street);
      if (idx === STREETS.length - 1) {
        this.endHand();
        return;
      }
      const next = must(STREETS[idx + 1]);
      this.street = next;
      for (const p of this.players) {
        p.roundBet = 0;
        p.acted = false;
        p.actedAtCounter = 0;
      }
      this.currentBet = 0;
      this.raiseCounter = 0;
      this.minRaiseInc = this.opts.bigBlind;
      this.draw(); // burn
      const n = next === 'flop' ? 3 : 1;
      const newCards: Card[] = [];
      for (let i = 0; i < n; i++) newCards.push(this.draw());
      this.board.push(...newCards);
      this.emit(PUBLIC, { type: 'street', handNo: this.handNo, street: next, board: [...this.board], newCards, pot: this.pot() });
      const actors = this.players.filter((p) => this.canAct(p));
      if (actors.length >= 2) {
        this.toActSeat = this.nextSeat(this.buttonSeat, (p) => this.needsAction(p));
        if (this.toActSeat !== null) return;
      }
      // Fewer than two players can bet: run the board out.
    }
  }

  /** Side pots from current hand commitments. Folded chips feed the pots they reach. */
  static computePots(players: Pick<EnginePlayer, 'id' | 'handBet' | 'folded' | 'out'>[]): PotInfo[] {
    const live = players.filter((p) => !p.folded && !p.out && p.handBet > 0);
    const levels = [...new Set(live.map((p) => p.handBet))].sort((a, b) => a - b);
    const pots: PotInfo[] = [];
    let prev = 0;
    for (const level of levels) {
      let amount = 0;
      for (const p of players) amount += Math.max(0, Math.min(p.handBet, level) - Math.min(p.handBet, prev));
      const eligible = live.filter((p) => p.handBet >= level).map((p) => p.id);
      const last = pots[pots.length - 1];
      // Merge pots with identical eligibility (e.g. a folded player's partial contribution level).
      if (last && last.eligible.length === eligible.length && last.eligible.every((e) => eligible.includes(e))) last.amount += amount;
      else pots.push({ amount, eligible });
      prev = level;
    }
    // Chips committed above the highest live level (only possible from folded players) join the top pot.
    let extra = 0;
    for (const p of players) extra += Math.max(0, p.handBet - prev);
    const top = pots[pots.length - 1];
    if (extra > 0 && top) top.amount += extra;
    return pots;
  }

  currentPots(): PotInfo[] {
    return PokerGame.computePots(this.players);
  }

  private returnUncalled() {
    const sorted = [...this.players].sort((a, b) => b.handBet - a.handBet);
    const top = sorted[0];
    const second = sorted[1];
    if (!top || !second) return;
    const diff = top.handBet - second.handBet;
    if (diff > 0) {
      top.handBet -= diff;
      top.roundBet = Math.max(0, top.roundBet - diff);
      top.stack += diff;
      if (top.stack > 0) top.allIn = false;
      this.emit(PUBLIC, { type: 'uncalled_return', handNo: this.handNo, participantId: top.id, amount: diff });
    }
  }

  /** Seats clockwise from the left of the button, used for odd chips and reveal order. */
  private seatOrderFromButton(): EnginePlayer[] {
    const n = this.players.length;
    const out: EnginePlayer[] = [];
    for (let k = 1; k <= n; k++) out.push(this.bySeat((this.buttonSeat + k) % n));
    return out;
  }

  private endHand() {
    this.returnUncalled();
    const contenders = this.inHand();
    const pots = this.currentPots();
    if (contenders.length === 1) {
      const w = must(contenders[0]);
      const amount = pots.reduce((s, pt) => s + pt.amount, 0);
      w.stack += amount;
      this.emit(PUBLIC, {
        type: 'pot_awarded',
        handNo: this.handNo,
        potIndex: 0,
        amount,
        winners: [{ participantId: w.id, amount, handName: null }],
        uncontested: true,
      });
    } else {
      const values = new Map<string, HandValue>();
      const order = this.seatOrderFromButton().filter((p) => !p.folded && !p.out);
      for (const p of order) values.set(p.id, evaluateBest([...p.hole, ...this.board]));
      this.emit(PUBLIC, {
        type: 'showdown',
        handNo: this.handNo,
        reveals: order.map((p) => {
          const v = must(values.get(p.id));
          return { participantId: p.id, cards: [...p.hole], handName: v.name, best: v.best };
        }),
      });
      pots.forEach((pot, potIndex) => {
        let best: number[] | null = null;
        let winners: string[] = [];
        for (const id of pot.eligible) {
          const v = values.get(id);
          if (!v) continue;
          const c = best ? compareScores(v.score, best) : 1;
          if (c > 0) {
            best = v.score;
            winners = [id];
          } else if (c === 0) winners.push(id);
        }
        const share = Math.floor(pot.amount / winners.length);
        let remainder = pot.amount - share * winners.length;
        const payouts = new Map<string, number>(winners.map((w) => [w, share]));
        for (const p of this.seatOrderFromButton()) {
          if (remainder === 0) break;
          if (payouts.has(p.id)) {
            payouts.set(p.id, must(payouts.get(p.id)) + 1);
            remainder -= 1;
          }
        }
        for (const [id, amt] of payouts) must(this.player(id)).stack += amt;
        this.emit(PUBLIC, {
          type: 'pot_awarded',
          handNo: this.handNo,
          potIndex,
          amount: pot.amount,
          winners: [...payouts].map(([participantId, amt]) => ({
            participantId,
            amount: amt,
            handName: values.get(participantId)?.name ?? null,
          })),
          uncontested: false,
        });
      });
    }
    for (const p of this.players) {
      p.handBet = 0;
      p.roundBet = 0;
    }
    // Eliminations: players who started the hand and have no chips left.
    const busted = this.players.filter((p) => !p.out && p.stack === 0);
    const remainingBefore = this.alive().length;
    for (const p of busted) {
      p.out = true;
      this.eliminatedCount += 1;
      this.emit(PUBLIC, { type: 'eliminated', handNo: this.handNo, participantId: p.id, place: remainingBefore - busted.length + 1 });
    }
    this.handInProgress = false;
    this.toActSeat = null;
    const stacks: Record<string, number> = {};
    for (const p of this.players) stacks[p.id] = p.stack;
    this.emit(PUBLIC, { type: 'hand_end', handNo: this.handNo, stacks });
    const sum = this.players.reduce((s, p) => s + p.stack, 0);
    if (sum !== this.totalChips) throw new Error(`Chip conservation violated: ${sum} != ${this.totalChips}`);
    if (this.alive().length < 2 || this.handNo >= this.opts.handsPerGame) this.gameOver = true;
  }

  /** Ends the game and emits the final standings. */
  finishGame(incompleteReason: string | null = null) {
    this.gameOver = true;
    const stacks: Record<string, number> = {};
    for (const p of this.players) stacks[p.id] = p.stack;
    const max = Math.max(...this.players.map((p) => p.stack));
    const winnerIds = this.players.filter((p) => p.stack === max).map((p) => p.id);
    this.emit(PUBLIC, { type: 'game_end', gameNo: this.opts.gameNo, stacks, winnerIds, handsPlayed: this.handNo, incompleteReason });
    return { stacks, winnerIds };
  }

  /** Abandons an unfinished hand (used only when a game is cut off): commitments go back to their owners. */
  abortHand() {
    if (!this.handInProgress) return;
    for (const p of this.players) {
      p.stack += p.handBet;
      p.handBet = 0;
      p.roundBet = 0;
    }
    this.handInProgress = false;
    this.toActSeat = null;
  }

  /* ---------------- player-specific snapshot ---------------- */

  /** Factual state visible to one player. Built only from public state plus that player's own cards. */
  snapshotFor(id: string) {
    const me = this.player(id);
    if (!me) throw new Error('Unknown player');
    const legal = this.legalActions(id);
    return {
      hand: this.handNo,
      handsRemainingAfterThis: this.handsRemaining(),
      bettingRound: this.street,
      blinds: { small: this.opts.smallBlind, big: this.opts.bigBlind },
      yourCards: [...me.hole],
      communityCards: [...this.board],
      pot: this.pot(),
      pots: this.currentPots().map((p) => ({
        amount: p.amount,
        eligible: p.eligible.map((e) => this.player(e)?.name ?? e),
      })),
      currentBetToMatch: this.currentBet,
      players: this.players.map((p) => ({
        seat: p.seat + 1,
        name: p.name,
        you: p.id === id,
        stack: p.stack,
        betThisRound: p.roundBet,
        status: p.out ? 'eliminated' : p.folded ? 'folded' : p.allIn ? 'all-in' : 'active',
        position: [p.seat === this.buttonSeat ? 'dealer' : null, p.seat === this.sbSeat ? 'small blind' : null, p.seat === this.bbSeat ? 'big blind' : null]
          .filter(Boolean)
          .join(', '),
      })),
      yourTurn: legal !== null,
      amountToCall: legal?.toCall ?? 0,
      legalActions: legal
        ? {
            actions: legal.actions,
            bet: legal.minBet !== null ? { minTotal: legal.minBet, maxTotal: legal.maxBet } : undefined,
            raise: legal.minRaiseTo !== null ? { minTotal: legal.minRaiseTo, maxTotal: legal.maxRaiseTo } : undefined,
            allInTotal: legal.allInTotal,
          }
        : null,
    };
  }
}

export type PlayerSnapshot = ReturnType<PokerGame['snapshotFor']>;
