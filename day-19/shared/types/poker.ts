/**
 * Types shared by the server (engine, harness, runner) and the client (table, replay, observatory).
 * Type-only: no runtime code, so both builds can import it.
 */

/** Card as a two-character code: rank (2-9, T, J, Q, K, A) + suit (c, d, h, s). e.g. "As", "Td". */
export type Card = string;

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export type ActionType = 'check' | 'call' | 'bet' | 'raise' | 'fold' | 'all_in';

export type PlayerKind = 'llm' | 'baseline';

/** A participant chosen in the lobby. Same model may appear several times. */
export interface Participant {
  /** Stable key for the whole evaluation: memory store owner. e.g. "p1". */
  id: string;
  kind: PlayerKind;
  /** Model identifier: UC model service full name or serving endpoint name. Empty for baseline. */
  model: string;
  /** How the model is reached. */
  route: 'model-service' | 'serving-endpoint' | 'none';
  /** Display name shown to spectators and other agents, e.g. "Sonnet 4.5 (2)". */
  name: string;
  /** Seat color index 1-6. */
  color: number;
}

export interface EvaluationConfig {
  mode: 'poker-night' | 'continuous';
  participants: Participant[];
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
  handsPerGame: number;
  /** Continuous mode only. Minutes. */
  durationMinutes: number;
  /** Grace period for the active game after the deadline. Seconds. */
  graceSeconds: number;
  memoryEnabled: boolean;
  seed: string;
  /** Per decision wall-clock timeout. Seconds. 0 = none. */
  decisionTimeoutSeconds: number;
  /** Max inference calls per decision (including memory tool rounds and invalid retries). */
  decisionBudget: number;
  /** Max inference calls during the end-of-game memory phase. */
  reflectionBudget: number;
  /** Max output tokens per inference call. */
  maxOutputTokens: number;
  /** Approximate prompt token budget before a context failure is recorded. */
  contextTokenBudget: number;
  /** Optional evaluation id whose final memories seed this evaluation. */
  memorySnapshotFrom: string | null;
}

export type EvaluationStatus = 'pending' | 'running' | 'paused' | 'stopping' | 'completed' | 'stopped' | 'interrupted' | 'failed';

export interface EvaluationSummary {
  id: string;
  config: EvaluationConfig;
  status: EvaluationStatus;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  deadline: string | null;
  gamesCompleted: number;
  gamesIncomplete: number;
  currentGameId: string | null;
  error: string | null;
  /** Long-term notes each participant holds at the end of this run, by participant id. */
  noteCounts: Record<string, number>;
}

/**
 * Which earlier player hands their notes to which new player (source id → target id).
 * Same seat and model first, then the same model in any seat; each source is used once.
 */
export function noteHandover(target: Participant[], source: Participant[]): Map<string, string> {
  const mapping = new Map<string, string>();
  const used = new Set<string>();
  const llm = (p: Participant) => p.kind === 'llm';
  for (const p of target.filter(llm)) {
    const s = source.find((x) => llm(x) && x.id === p.id && x.model === p.model);
    if (s) {
      mapping.set(s.id, p.id);
      used.add(s.id);
    }
  }
  const placed = new Set(mapping.values());
  for (const p of target.filter(llm)) {
    if (placed.has(p.id)) continue;
    const s = source.find((x) => llm(x) && !used.has(x.id) && x.model === p.model);
    if (s) {
      mapping.set(s.id, p.id);
      used.add(s.id);
      placed.add(p.id);
    }
  }
  return mapping;
}

export type GameStatus = 'running' | 'completed' | 'incomplete';

export interface GameSummary {
  id: string;
  evaluationId: string;
  gameNo: number;
  seed: string;
  status: GameStatus;
  startedAt: string;
  endedAt: string | null;
  handsPlayed: number;
  /** Seat order for this game: participant ids by seat index. */
  seats: string[];
  /** Final stacks by participant id. */
  finalStacks: Record<string, number> | null;
  winnerIds: string[];
  incompleteReason: string | null;
}

/* ---------------- Event stream ---------------- */

/** Who may see an event. `public`: everyone at the table. `private`: only that participant (and spectators). `spectator`: harness activity, never delivered to agents. */
export type Visibility = { kind: 'public' } | { kind: 'private'; to: string } | { kind: 'spectator' };

export interface SeatInfo {
  seat: number;
  participantId: string;
  name: string;
  stack: number;
}

export interface PotInfo {
  amount: number;
  /** Participant ids eligible to win this pot. */
  eligible: string[];
}

export type GameEvent =
  | { type: 'game_start'; gameNo: number; seats: SeatInfo[]; smallBlind: number; bigBlind: number; handsPerGame: number; seed: string }
  | { type: 'hand_start'; handNo: number; buttonSeat: number; sbSeat: number; bbSeat: number; stacks: Record<string, number> }
  | { type: 'hole_cards'; handNo: number; participantId: string; cards: Card[] }
  | { type: 'blind'; handNo: number; participantId: string; blind: 'small' | 'big'; amount: number; allIn: boolean }
  | {
      type: 'action';
      handNo: number;
      street: Street;
      participantId: string;
      action: ActionType;
      /** Chips moved from stack into the pot by this action. */
      chipsAdded: number;
      /** Player's total commitment this betting round after the action. */
      roundTotal: number;
      allIn: boolean;
      stackAfter: number;
      potAfter: number;
      /** Set when the deterministic fallback acted for the player. */
      fallback: string | null;
    }
  | { type: 'street'; handNo: number; street: Street; board: Card[]; newCards: Card[]; pot: number }
  | { type: 'uncalled_return'; handNo: number; participantId: string; amount: number }
  | {
      type: 'showdown';
      handNo: number;
      reveals: { participantId: string; cards: Card[]; handName: string; best: Card[] }[];
    }
  | {
      type: 'pot_awarded';
      handNo: number;
      potIndex: number;
      amount: number;
      winners: { participantId: string; amount: number; handName: string | null }[];
      /** True when everyone else folded (no showdown). */
      uncontested: boolean;
    }
  | { type: 'eliminated'; handNo: number; participantId: string; place: number }
  | { type: 'hand_end'; handNo: number; stacks: Record<string, number> }
  | { type: 'game_end'; gameNo: number; stacks: Record<string, number>; winnerIds: string[]; handsPlayed: number; incompleteReason: string | null }
  /* ---- spectator-only harness activity ---- */
  | { type: 'turn_start'; handNo: number; participantId: string }
  | { type: 'observation'; participantId: string; fromSeq: number; toSeq: number; content: string; phase: 'turn' | 'game_start' | 'reflection' }
  | {
      type: 'inference';
      participantId: string;
      callNo: number;
      latencyMs: number;
      inputTokens: number;
      outputTokens: number;
      contextTokens: number;
      text: string | null;
      toolCalls: { name: string; args: string }[];
      error: string | null;
    }
  | { type: 'tool_result'; participantId: string; tool: string; args: string; result: string; ok: boolean }
  | { type: 'invalid_action'; participantId: string; args: string; reason: string }
  | { type: 'memory_op'; participantId: string; op: 'read' | 'create' | 'update' | 'delete'; memoryId: string; header: string | null; ok: boolean }
  | { type: 'turn_end'; participantId: string; elapsedMs: number; calls: number; fallback: string | null }
  | { type: 'reflection_start'; participantId: string }
  | { type: 'reflection_end'; participantId: string; calls: number }
  | { type: 'agent_failure'; participantId: string; kind: 'timeout' | 'budget' | 'context_limit' | 'inference_error'; detail: string }
  /** A player's stated reasoning: the `reasoning` argument of play, free text beside a tool call, or the house player's rule. */
  | { type: 'thought'; participantId: string; handNo: number; street: Street; text: string; source: 'play' | 'text' | 'rule' }
  /**
   * Which long-term notes a player drew on for one accepted action. `read`: notes it re-read with read_memory during
   * this turn (observed). `cited`: notes it named in play's memories_used (self-reported; may be incomplete or wrong).
   */
  | {
      type: 'memory_influence';
      participantId: string;
      gameNo: number;
      handNo: number;
      street: Street;
      action: ActionType;
      read: { id: string; header: string }[];
      cited: { id: string; header: string }[];
    }
  /** A spectator asked a player a question in a private side conversation; never shown to any player. */
  | { type: 'spectator_question'; participantId: string; question: string; answer: string | null; error: string | null; latencyMs: number }
  /** After a game: the player's own one-paragraph take — its strategy, its read on the others, who it thinks is strongest. */
  | {
      type: 'game_summary';
      participantId: string;
      gameNo: number;
      /** Prose fallback (older games, or a model that answered in plain text). */
      summary: string | null;
      strongestId: string | null;
      error: string | null;
      latencyMs: number;
      /** Bullets on its own strategy. */
      strategy?: string[];
      /** One bullet per opponent (participantId null when the name couldn't be matched). */
      reads?: { participantId: string | null; text: string }[];
      strongestWhy?: string | null;
    };

/** Answer to a spectator's question to one player. */
export interface AskResult {
  participantId: string;
  question: string;
  answer: string | null;
  error: string | null;
  latencyMs: number;
}

export type GameEventType = GameEvent['type'];

export interface StoredEvent {
  gameId: string;
  seq: number;
  ts: number;
  visibility: Visibility;
  event: GameEvent;
}

/* ---------------- Memory ---------------- */

export interface Memory {
  id: string;
  participantId: string;
  header: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  gameNo: number;
  readCount: number;
}

export interface MemoryEventRecord {
  id: number;
  evaluationId: string;
  participantId: string;
  memoryId: string;
  op: 'create' | 'update' | 'delete' | 'read' | 'seed';
  header: string | null;
  body: string | null;
  gameNo: number;
  ts: string;
}

/** One move a player's notes shaped (see the memory_influence event). */
export type MemoryInfluenceRecord = Extract<GameEvent, { type: 'memory_influence' }> & { gameId: string; seq: number };

export const MEMORY_LIMITS = { maxMemories: 20, headerChars: 500, bodyChars: 1000 } as const;

/* ---------------- Models ---------------- */

export interface ModelOption {
  model: string;
  route: 'model-service' | 'serving-endpoint';
  label: string;
  /** Short display name used for players, e.g. "Sonnet 4.5". */
  shortName: string;
}

/* ---------------- Analytics ---------------- */

export interface ParticipantStats {
  participantId: string;
  name: string;
  model: string;
  color: number;
  gamesPlayed: number;
  gamesWon: number;
  handsPlayed: number;
  handsWon: number;
  netChips: number;
  bbPer100: number | null;
  vpip: number | null;
  pfr: number | null;
  aggression: number | null;
  foldFrequency: number | null;
  showdownWinRate: number | null;
  showdowns: number;
  invalidActions: number;
  timeouts: number;
  fallbacks: number;
  inferenceCalls: number;
  avgLatencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  memoryReads: number;
  memoryCreates: number;
  memoryUpdates: number;
  memoryDeletes: number;
}

export interface EvaluationStats {
  evaluationId: string;
  gamesCompleted: number;
  gamesIncomplete: number;
  handsPlayed: number;
  participants: ParticipantStats[];
  /** Cumulative net chips in big blinds, one row per hand across games. Keys: participant ids. */
  cumulative: Record<string, number | string>[];
  /** Prompt tokens per inference call over the course of each game. */
  contextSeries: { participantId: string; gameNo: number; callIndex: number; contextTokens: number }[];
  /** Memory count per participant at the end of each game. */
  memoryEvolution: Record<string, number | string>[];
}
