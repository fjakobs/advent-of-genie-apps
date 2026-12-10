import { GameEngine } from './engine';
import { requestAiMove } from './aiDecide';
import type { AgentDebug, RoundResult } from '../AgentDebug';

// Headless round driver for validation. Steps the engine at a fixed timestep
// and periodically awaits a real AI_DECIDE decision for the AI skier, so we can
// verify the REST-backed opponent steers and threads gates even when
// requestAnimationFrame is paused (e.g. a backgrounded preview).

/** Simple gate-seeking + obstacle-dodging autopilot for the headless human. */
function humanAutopilot(engine: GameEngine): number {
  const s = engine.human;
  const gate = engine.field.gates.find((g) => g.d - s.distance > 0.5);
  let goal = gate ? gate.x : 0;
  // Nudge away from the nearest hazard right in front.
  const hz = engine.field.obstacles
    .filter((o) => o.deadly && o.d - s.distance > 1 && o.d - s.distance < 26)
    .sort((a, b) => a.d - b.d)[0];
  if (hz && Math.abs(hz.x - goal) < 0.14) goal += hz.x >= goal ? -0.16 : 0.16;
  const diff = goal - s.x;
  return Math.abs(diff) < 0.03 ? 0 : Math.sign(diff);
}

async function playRound(opts: { human?: 'straight' | 'autopilot'; maxSteps?: number } = {}): Promise<RoundResult> {
  const mode = opts.human ?? 'straight';
  const maxSteps = Math.min(opts.maxSteps ?? 6000, 30000);
  const engine = new GameEngine((Math.random() * 2 ** 31) | 0);
  const dt = 1 / 60;
  let sinceDecision = Infinity;
  const moves: string[] = [];

  for (let i = 0; i < maxSteps && !engine.over; i++) {
    engine.humanSteer = mode === 'autopilot' ? humanAutopilot(engine) : 0;
    sinceDecision += dt;
    if (engine.ai.alive && sinceDecision >= 0.12) {
      sinceDecision = 0;
      const state = engine.buildAiState();
      if (state) {
        const decision = await requestAiMove(state);
        if (decision) {
          engine.applyAiDecision(decision);
          if (moves.length < 20) moves.push(decision.move);
        }
      }
    }
    engine.update(dt);
  }

  const snap = engine.snapshot();
  return {
    winner: snap.winner,
    humanDist: Math.round(engine.human.finalDistance || engine.human.distance),
    aiDist: Math.round(engine.ai.finalDistance || engine.ai.distance),
    decisions: moves.length,
    moves,
    aiGatesPassed: engine.ai.gateCursor,
    humanGatesPassed: engine.human.gateCursor,
    humanCrash: engine.human.alive ? null : engine.human.crashKind,
    aiCrash: engine.ai.alive ? null : engine.ai.crashKind,
  };
}

if (import.meta.env.DEV) {
  const dbg: AgentDebug = { ...(window.agentDebug ?? {}), main: { playRound } };
  window.agentDebug = dbg;
}
