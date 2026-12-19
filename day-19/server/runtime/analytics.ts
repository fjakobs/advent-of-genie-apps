import type { EvaluationStats, EvaluationSummary, GameSummary, MemoryEventRecord, ParticipantStats, StoredEvent } from '../../shared/types/poker';

/** Every figure is derived from the stored event log and memory events, never from model claims. */
export function computeStats(evaluation: EvaluationSummary, games: GameSummary[], events: StoredEvent[], memoryEvents: MemoryEventRecord[]): EvaluationStats {
  const cfg = evaluation.config;
  const bb = cfg.bigBlind;
  const ps = new Map<string, ParticipantStats & { latencySum: number; latencyN: number; vpipHands: number; pfrHands: number; aggr: number; calls: number; folds: number; actions: number; showdownWins: number }>();
  for (const p of cfg.participants) {
    ps.set(p.id, {
      participantId: p.id,
      name: p.name,
      model: p.kind === 'baseline' ? 'Rule-based house player' : p.model,
      color: p.color,
      gamesPlayed: 0,
      gamesWon: 0,
      handsPlayed: 0,
      handsWon: 0,
      netChips: 0,
      bbPer100: null,
      vpip: null,
      pfr: null,
      aggression: null,
      foldFrequency: null,
      showdownWinRate: null,
      showdowns: 0,
      invalidActions: 0,
      timeouts: 0,
      fallbacks: 0,
      inferenceCalls: 0,
      avgLatencyMs: null,
      inputTokens: 0,
      outputTokens: 0,
      memoryReads: 0,
      memoryCreates: 0,
      memoryUpdates: 0,
      memoryDeletes: 0,
      latencySum: 0,
      latencyN: 0,
      vpipHands: 0,
      pfrHands: 0,
      aggr: 0,
      calls: 0,
      folds: 0,
      actions: 0,
      showdownWins: 0,
    });
  }
  const gameById = new Map(games.map((g) => [g.id, g]));
  const finished = games.filter((g) => g.status !== 'running');
  for (const g of finished) {
    for (const id of g.seats) {
      const s = ps.get(id);
      if (!s) continue;
      s.gamesPlayed += 1;
      if (g.status === 'completed' && g.winnerIds.includes(id)) s.gamesWon += 1;
      if (g.finalStacks) s.netChips += (g.finalStacks[id] ?? cfg.startingStack) - cfg.startingStack;
    }
  }

  const cumulative: Record<string, number | string>[] = [];
  const running = new Map<string, number>();
  const baseByGame = new Map<string, number>(); // completed games' net before current game
  const contextSeries: EvaluationStats['contextSeries'] = [];
  const callIndex = new Map<string, number>();
  let handIndex = 0;
  let handsTotal = 0;
  // Per hand flags
  let vpipSeen = new Set<string>();
  let pfrSeen = new Set<string>();
  let wonSeen = new Set<string>();

  for (const ev of events) {
    const e = ev.event;
    const game = gameById.get(ev.gameId);
    const gameNo = game?.gameNo ?? 0;
    switch (e.type) {
      case 'game_start':
        for (const [id, v] of running) baseByGame.set(id, v);
        break;
      case 'hand_start':
        vpipSeen = new Set();
        pfrSeen = new Set();
        wonSeen = new Set();
        break;
      case 'hole_cards': {
        const s = ps.get(e.participantId);
        if (s) s.handsPlayed += 1;
        break;
      }
      case 'action': {
        const s = ps.get(e.participantId);
        if (!s) break;
        s.actions += 1;
        if (e.action === 'fold') s.folds += 1;
        if (e.action === 'call') s.calls += 1;
        if (e.action === 'bet' || e.action === 'raise' || (e.action === 'all_in' && e.chipsAdded > 0)) s.aggr += 1;
        if (e.fallback) s.fallbacks += 1;
        if (e.street === 'preflop') {
          if (['call', 'bet', 'raise', 'all_in'].includes(e.action) && !vpipSeen.has(s.participantId)) {
            vpipSeen.add(s.participantId);
            s.vpipHands += 1;
          }
          if (['bet', 'raise', 'all_in'].includes(e.action) && !pfrSeen.has(s.participantId)) {
            pfrSeen.add(s.participantId);
            s.pfrHands += 1;
          }
        }
        break;
      }
      case 'showdown':
        for (const r of e.reveals) {
          const s = ps.get(r.participantId);
          if (s) s.showdowns += 1;
        }
        break;
      case 'pot_awarded':
        for (const w of e.winners) {
          const s = ps.get(w.participantId);
          if (!s) continue;
          if (!wonSeen.has(w.participantId)) {
            wonSeen.add(w.participantId);
            s.handsWon += 1;
            if (!e.uncontested) s.showdownWins += 1;
          }
        }
        break;
      case 'hand_end': {
        handIndex += 1;
        handsTotal += 1;
        const row: Record<string, number | string> = { hand: handIndex, label: `G${gameNo} · H${e.handNo}` };
        for (const [id, stack] of Object.entries(e.stacks)) {
          const v = (baseByGame.get(id) ?? 0) + (stack - cfg.startingStack);
          running.set(id, v);
          row[id] = Math.round((v / bb) * 10) / 10;
        }
        cumulative.push(row);
        break;
      }
      case 'game_end':
        for (const [id, stack] of Object.entries(e.stacks)) running.set(id, (baseByGame.get(id) ?? 0) + (stack - cfg.startingStack));
        break;
      case 'invalid_action': {
        const s = ps.get(e.participantId);
        if (s) s.invalidActions += 1;
        break;
      }
      case 'agent_failure': {
        const s = ps.get(e.participantId);
        if (s && e.kind === 'timeout') s.timeouts += 1;
        break;
      }
      case 'inference': {
        const s = ps.get(e.participantId);
        if (!s) break;
        s.inferenceCalls += 1;
        s.inputTokens += e.inputTokens;
        s.outputTokens += e.outputTokens;
        if (!e.error) {
          s.latencySum += e.latencyMs;
          s.latencyN += 1;
        }
        const key = `${ev.gameId}:${e.participantId}`;
        const idx = (callIndex.get(key) ?? 0) + 1;
        callIndex.set(key, idx);
        if (e.contextTokens > 0) contextSeries.push({ participantId: e.participantId, gameNo, callIndex: idx, contextTokens: e.contextTokens });
        break;
      }
      default:
        break;
    }
  }

  for (const m of memoryEvents) {
    const s = ps.get(m.participantId);
    if (!s) continue;
    if (m.op === 'read') s.memoryReads += 1;
    else if (m.op === 'create') s.memoryCreates += 1;
    else if (m.op === 'update') s.memoryUpdates += 1;
    else if (m.op === 'delete') s.memoryDeletes += 1;
  }

  // Memory count per participant at the end of each game.
  const memoryEvolution: Record<string, number | string>[] = [];
  const maxGame = Math.max(0, ...games.map((g) => g.gameNo));
  const counts = new Map<string, number>();
  const sorted = [...memoryEvents].sort((a, b) => a.id - b.id);
  let i = 0;
  for (let gn = 0; gn <= maxGame; gn++) {
    while (i < sorted.length && (sorted[i]?.gameNo ?? 0) <= gn) {
      const m = sorted[i];
      i++;
      if (!m) continue;
      if (m.op === 'create' || m.op === 'seed') counts.set(m.participantId, (counts.get(m.participantId) ?? 0) + 1);
      if (m.op === 'delete') counts.set(m.participantId, Math.max(0, (counts.get(m.participantId) ?? 0) - 1));
    }
    if (gn === 0 && !sorted.some((m) => m.op === 'seed')) continue;
    const row: Record<string, number | string> = { game: gn === 0 ? 'Start' : `Game ${gn}` };
    for (const p of cfg.participants) if (p.kind === 'llm') row[p.id] = counts.get(p.id) ?? 0;
    memoryEvolution.push(row);
  }

  const participants: ParticipantStats[] = [...ps.values()].map((s) => {
    const { latencySum, latencyN, vpipHands, pfrHands, aggr, calls, folds, actions, showdownWins, ...rest } = s;
    return {
      ...rest,
      bbPer100: s.handsPlayed ? Math.round((s.netChips / bb / s.handsPlayed) * 100 * 10) / 10 : null,
      vpip: s.handsPlayed ? vpipHands / s.handsPlayed : null,
      pfr: s.handsPlayed ? pfrHands / s.handsPlayed : null,
      aggression: calls ? aggr / calls : aggr ? aggr : null,
      foldFrequency: actions ? folds / actions : null,
      showdownWinRate: s.showdowns ? showdownWins / s.showdowns : null,
      avgLatencyMs: latencyN ? Math.round(latencySum / latencyN) : null,
    };
  });

  return {
    evaluationId: evaluation.id,
    gamesCompleted: games.filter((g) => g.status === 'completed').length,
    gamesIncomplete: games.filter((g) => g.status === 'incomplete').length,
    handsPlayed: handsTotal,
    participants,
    cumulative,
    contextSeries,
    memoryEvolution,
  };
}
