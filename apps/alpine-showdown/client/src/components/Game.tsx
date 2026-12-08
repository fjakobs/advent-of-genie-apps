import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from '../game/engine';
import { Renderer, triggerGateEffect } from '../game/renderer';
import { requestAiMove, type Move } from '../game/aiDecide';

type Phase = 'idle' | 'playing' | 'over';

interface Stats {
  wins: number;
  losses: number;
  ties: number;
  best: number;
  games: number;
}

const STATS_KEY = 'alpine-showdown-stats-v1';
// Pipeline AI_DECIDE calls (AI Functions REST API, ~300ms each): fire fresh
// requests on a tight cadence with a couple in flight, then apply whichever
// newest decision returns. Fast enough for crisp, real-time reactions.
const AI_REQUEST_INTERVAL = 120; // ms between dispatched requests
const AI_MAX_CONCURRENT = 3;

function loadStats(): Stats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Stats>;
      return { wins: 0, losses: 0, ties: 0, best: 0, games: 0, ...parsed };
    }
  } catch {
    /* ignore */
  }
  return { wins: 0, losses: 0, ties: 0, best: 0, games: 0 };
}

const MOVE_ARROW: Record<Move, string> = { left: '◀', right: '▶', straight: '▲' };
const MOVE_LABEL: Record<Move, string> = { left: 'STEER LEFT', right: 'STEER RIGHT', straight: 'HOLD LINE' };

interface Hud {
  humanDist: number;
  aiDist: number;
  humanAlive: boolean;
  aiAlive: boolean;
  humanSpeed: number;
  decision: { move: Move; confidence: number } | null;
  thinking: boolean;
}

export function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine>(new GameEngine(1));
  const rendererRef = useRef<Renderer>(new Renderer());
  const phaseRef = useRef<Phase>('idle');
  const keysRef = useRef({ left: false, right: false });
  const inFlightRef = useRef(0);
  const lastAiReqRef = useRef(0);
  const seqRef = useRef(0);
  const appliedSeqRef = useRef(-1);
  const controllersRef = useRef<Set<AbortController>>(new Set());
  const pausedRef = useRef(false);

  const [phase, setPhase] = useState<Phase>('idle');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<Hud>({
    humanDist: 0,
    aiDist: 0,
    humanAlive: true,
    aiAlive: true,
    humanSpeed: 0,
    decision: null,
    thinking: false,
  });
  const [winner, setWinner] = useState<'human' | 'ai' | 'tie' | null>(null);
  const [finalDist, setFinalDist] = useState({ human: 0, ai: 0 });
  const [stats, setStats] = useState<Stats>(loadStats);
  const [showAi, setShowAi] = useState(true);

  const setPhaseBoth = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const startGame = useCallback(() => {
    controllersRef.current.forEach((c) => c.abort());
    controllersRef.current.clear();
    const seed = (Math.random() * 2 ** 31) | 0;
    engineRef.current.reset(seed);
    inFlightRef.current = 0;
    seqRef.current = 0;
    appliedSeqRef.current = -1;
    lastAiReqRef.current = 0;
    keysRef.current = { left: false, right: false };
    pausedRef.current = false;
    setPaused(false);
    setWinner(null);
    setHud((h) => ({ ...h, decision: null, thinking: false }));
    setPhaseBoth('playing');
  }, [setPhaseBoth]);

  const togglePause = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  }, []);

  // Prime the AI_DECIDE backend on load so the first in-game call is instant.
  useEffect(() => {
    void requestAiMove('Warm-up: the AI ski racer is at track position X=0.00 and the lane ahead is clear.');
  }, []);

  // Keyboard controls.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') {
        keysRef.current.left = true;
        e.preventDefault();
      } else if (k === 'arrowright' || k === 'd') {
        keysRef.current.right = true;
        e.preventDefault();
      } else if (k === ' ' || k === 'enter') {
        if (phaseRef.current !== 'playing') startGame();
        e.preventDefault();
      } else if (k === 'p') {
        togglePause();
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') keysRef.current.left = false;
      else if (k === 'arrowright' || k === 'd') keysRef.current.right = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [startGame, togglePause]);

  // Canvas sizing (DPR-aware).
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // Main loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let hudTick = 0;

    const requestAi = (now: number) => {
      const engine = engineRef.current;
      if (phaseRef.current !== 'playing' || !engine.ai.alive) return;
      if (inFlightRef.current >= AI_MAX_CONCURRENT || now - lastAiReqRef.current < AI_REQUEST_INTERVAL) return;
      const state = engine.buildAiState();
      if (!state) return;
      lastAiReqRef.current = now;
      const seq = ++seqRef.current;
      const ctrl = new AbortController();
      controllersRef.current.add(ctrl);
      inFlightRef.current++;
      void requestAiMove(state, ctrl.signal)
        .then((decision) => {
          // Apply only the freshest decision — out-of-order arrivals are dropped.
          if (decision && phaseRef.current === 'playing' && seq > appliedSeqRef.current) {
            appliedSeqRef.current = seq;
            engine.applyAiDecision(decision);
          }
        })
        .finally(() => {
          inFlightRef.current--;
          controllersRef.current.delete(ctrl);
        });
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const engine = engineRef.current;

      if (phaseRef.current === 'playing' && !pausedRef.current) {
        engine.humanSteer = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
        const prevHumanGC = engine.human.gateCursor;
        const prevAiGC = engine.ai.gateCursor;
        engine.update(dt);
        if (engine.human.gateCursor > prevHumanGC) {
          const g = engine.field.gates[engine.human.gateCursor - 1];
          if (g) triggerGateEffect(`${g.id}:human`, now);
        }
        if (engine.ai.gateCursor > prevAiGC) {
          const g = engine.field.gates[engine.ai.gateCursor - 1];
          if (g) triggerGateEffect(`${g.id}:ai`, now);
        }
        requestAi(now);

        if (engine.over) {
          const w = engine.winner;
          setWinner(w);
          setFinalDist({ human: engine.human.finalDistance, ai: engine.ai.finalDistance });
          setStats((prev) => {
            const next: Stats = {
              wins: prev.wins + (w === 'human' ? 1 : 0),
              losses: prev.losses + (w === 'ai' ? 1 : 0),
              ties: prev.ties + (w === 'tie' ? 1 : 0),
              best: Math.max(prev.best, engine.human.finalDistance),
              games: prev.games + 1,
            };
            try {
              localStorage.setItem(STATS_KEY, JSON.stringify(next));
            } catch {
              /* ignore */
            }
            return next;
          });
          setPhaseBoth('over');
        }
      }

      const rect = canvas.getBoundingClientRect();
      rendererRef.current.draw(ctx, engine, rect.width, rect.height, now);

      hudTick += dt;
      if (hudTick > 0.08) {
        hudTick = 0;
        setHud({
          humanDist: engine.human.distance,
          aiDist: engine.ai.distance,
          humanAlive: engine.human.alive,
          aiAlive: engine.ai.alive,
          humanSpeed: engine.human.speed,
          decision: engine.lastDecision,
          thinking: inFlightRef.current > 0,
        });
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [setPhaseBoth]);

  const leader = Math.max(hud.humanDist, hud.aiDist, 1);

  return (
    <div className="stage" ref={stageRef}>
      <canvas ref={canvasRef} className="game-canvas" />

      {/* HUD */}
      <div className="hud">
        <ScorePanel
          side="human"
          label="HUMAN"
          dist={hud.humanDist}
          frac={hud.humanDist / leader}
          alive={hud.humanAlive}
        />
        <ScorePanel side="ai" label="AI" dist={hud.aiDist} frac={hud.aiDist / leader} alive={hud.aiAlive} right />
      </div>

      {/* AI decision visualisation */}
      {showAi && phase !== 'idle' && (
        <div className="ai-viz" aria-live="polite">
          <div className="ai-viz-head">
            <span className="ai-dot" data-on={hud.thinking} />
            Databricks <strong>AI_DECIDE</strong>
          </div>
          {hud.decision ? (
            <div className="ai-viz-body">
              <span className="ai-arrow">{MOVE_ARROW[hud.decision.move]}</span>
              <span className="ai-move">{MOVE_LABEL[hud.decision.move]}</span>
              <span className="ai-conf">{Math.round(hud.decision.confidence * 100)}%</span>
            </div>
          ) : (
            <div className="ai-viz-body muted">{hud.thinking ? 'deciding…' : 'standing by'}</div>
          )}
        </div>
      )}

      {/* Touch controls */}
      {phase === 'playing' && (
        <div className="touch-controls">
          <button
            className="touch-btn"
            aria-label="Steer left"
            onPointerDown={() => (keysRef.current.left = true)}
            onPointerUp={() => (keysRef.current.left = false)}
            onPointerLeave={() => (keysRef.current.left = false)}
          >
            ◀
          </button>
          <button
            className="touch-btn"
            aria-label="Steer right"
            onPointerDown={() => (keysRef.current.right = true)}
            onPointerUp={() => (keysRef.current.right = false)}
            onPointerLeave={() => (keysRef.current.right = false)}
          >
            ▶
          </button>
        </div>
      )}

      {/* Pause control */}
      {phase === 'playing' && (
        <button className="pause-btn" aria-label={paused ? 'Resume' : 'Pause'} onClick={togglePause}>
          {paused ? '▶' : '❚❚'}
        </button>
      )}

      {/* Pause overlay */}
      {phase === 'playing' && paused && (
        <Overlay>
          <p className="eyebrow">PAUSED</p>
          <h1 className="overlay-title">Paused</h1>
          <p className="overlay-sub">
            Press <kbd>P</kbd> to resume.
          </p>
          <button className="btn-primary" onClick={togglePause}>
            Resume
          </button>
        </Overlay>
      )}

      {/* Start overlay */}
      {phase === 'idle' && (
        <Overlay>
          <p className="eyebrow">DOWNHILL SURVIVAL · HUMAN vs. AI</p>
          <h1 className="overlay-title">Alpine Showdown</h1>
          <p className="overlay-sub">
            Race an AI skier powered by Databricks <strong>AI_DECIDE</strong> down a twin-lane mountain. Weave through
            every glowing gate and dodge the trees and rocks — miss a gate or clip a hazard and your run ends. Outlast
            the AI to win.
          </p>
          <div className="controls-hint">
            <span>
              <kbd>◀</kbd> <kbd>▶</kbd> or <kbd>A</kbd> <kbd>D</kbd> to steer · <kbd>P</kbd> to pause
            </span>
          </div>
          <button className="btn-primary" onClick={startGame}>
            Drop In
          </button>
          <StatsRow stats={stats} />
        </Overlay>
      )}

      {/* Game over overlay */}
      {phase === 'over' && (
        <Overlay>
          <p className="eyebrow">{winner === 'tie' ? 'DEAD HEAT' : winner === 'human' ? 'VICTORY' : 'DEFEAT'}</p>
          <h1 className="overlay-title" data-winner={winner ?? undefined}>
            {winner === 'human' ? 'You Win! 🏔️' : winner === 'ai' ? 'AI Wins' : "It's a Tie"}
          </h1>
          <div className="result-grid">
            <div className="result-cell human">
              <span className="result-label">HUMAN</span>
              <span className="result-dist">{Math.round(finalDist.human)}m</span>
              <span className="result-status">{winner === 'human' ? 'SURVIVED' : 'CRASHED'}</span>
            </div>
            <span className="result-vs">vs</span>
            <div className="result-cell ai">
              <span className="result-label">AI</span>
              <span className="result-dist">{Math.round(finalDist.ai)}m</span>
              <span className="result-status">{winner === 'ai' ? 'SURVIVED' : 'CRASHED'}</span>
            </div>
          </div>
          <button className="btn-primary" onClick={startGame}>
            Play Again
          </button>
          <StatsRow stats={stats} />
          <label className="ai-toggle">
            <input type="checkbox" checked={showAi} onChange={(e) => setShowAi(e.target.checked)} />
            Show AI_DECIDE visualisation
          </label>
        </Overlay>
      )}
    </div>
  );
}

function ScorePanel({
  side,
  label,
  dist,
  frac,
  alive,
  right,
}: {
  side: 'human' | 'ai';
  label: string;
  dist: number;
  frac: number;
  alive: boolean;
  right?: boolean;
}) {
  return (
    <div className={`score ${right ? 'score-right' : ''}`} data-side={side} data-dead={!alive}>
      <div className="score-label">
        {label}
        {!alive && <span className="score-out">OUT</span>}
      </div>
      <div className="score-dist">{Math.round(dist)}m</div>
      <div className="score-bar">
        <div className="score-bar-fill" style={{ width: `${Math.min(100, frac * 100)}%` }} />
      </div>
    </div>
  );
}

function StatsRow({ stats }: { stats: Stats }) {
  return (
    <div className="stats-row">
      <Stat label="WINS" value={stats.wins} tone="win" />
      <Stat label="LOSSES" value={stats.losses} tone="loss" />
      <Stat label="BEST" value={`${Math.round(stats.best)}m`} tone="best" />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className="stat" data-tone={tone}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="overlay">
      <div className="overlay-card">{children}</div>
    </div>
  );
}
