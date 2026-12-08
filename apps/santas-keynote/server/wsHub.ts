// WebSocket hub for live presentation sessions. The single server process keeps
// all state in memory (see sessionStore) and pushes tailored snapshots to every
// connected client whenever anything changes — no polling.
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  getSession,
  myVotes,
  pollResults,
  recordVote,
  registerParticipant,
  resetPolls,
  setPollOpen,
  setSlide,
  type Session,
} from './sessionStore';

const WS_PATH = '/api/ws';

type Role = 'presenter' | 'participant';

interface Conn {
  ws: WebSocket;
  role: Role | null;
  code: string | null;
  participantId: string | null;
  alive: boolean;
}

// code -> set of connections currently bound to that session
const rooms = new Map<string, Set<Conn>>();

function room(code: string): Set<Conn> {
  let set = rooms.get(code);
  if (!set) {
    set = new Set();
    rooms.set(code, set);
  }
  return set;
}

function activeParticipantCount(code: string): number {
  const set = rooms.get(code);
  if (!set) return 0;
  const ids = new Set<string>();
  for (const c of set) {
    if (c.role === 'participant' && c.participantId) ids.add(c.participantId);
  }
  return ids.size;
}

function participantList(session: Session, code: string) {
  // Only surface participants that are currently connected, newest first.
  const set = rooms.get(code);
  const connectedIds = new Set<string>();
  if (set) for (const c of set) if (c.participantId) connectedIds.add(c.participantId);
  return Object.values(session.participants)
    .filter((p) => connectedIds.has(p.id))
    .sort((a, b) => b.joinedAt - a.joinedAt)
    .map((p) => ({ id: p.id, username: p.username }));
}

function serializeFor(conn: Conn): unknown {
  if (!conn.code) return null;
  const session = getSession(conn.code);
  if (!session) return { t: 'error', code: 'not-found', message: 'Session ended.' };
  const base = {
    code: session.code,
    currentSlide: session.currentSlide,
    version: session.version,
    participantCount: activeParticipantCount(session.code),
    polls: pollResults(session),
  };
  if (conn.role === 'presenter') {
    return { t: 'state', role: 'presenter', ...base, participants: participantList(session, session.code) };
  }
  return {
    t: 'state',
    role: 'participant',
    ...base,
    myVotes: conn.participantId ? myVotes(session, conn.participantId) : {},
    you: conn.participantId ? { participantId: conn.participantId } : null,
  };
}

function send(conn: Conn, payload: unknown): void {
  if (conn.ws.readyState === WebSocket.OPEN) {
    conn.ws.send(JSON.stringify(payload));
  }
}

function broadcast(code: string): void {
  const set = rooms.get(code);
  if (!set) return;
  for (const conn of set) send(conn, serializeFor(conn));
}

function bind(conn: Conn, role: Role, code: string): Session | null {
  const session = getSession(code);
  if (!session) return null;
  conn.role = role;
  conn.code = session.code;
  room(session.code).add(conn);
  return session;
}

function handleMessage(conn: Conn, raw: string): void {
  let msg: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return;
    msg = parsed as Record<string, unknown>;
  } catch {
    return;
  }
  const t = msg.t;

  if (t === 'hostPresenter' && typeof msg.code === 'string') {
    const session = bind(conn, 'presenter', msg.code);
    if (!session) {
      send(conn, { t: 'error', code: 'not-found', message: 'Session not found.' });
      return;
    }
    send(conn, serializeFor(conn));
    return;
  }

  if (
    t === 'joinParticipant' &&
    typeof msg.code === 'string' &&
    typeof msg.participantId === 'string' &&
    typeof msg.username === 'string'
  ) {
    const session = bind(conn, 'participant', msg.code);
    if (!session) {
      send(conn, { t: 'error', code: 'not-found', message: 'Session not found.' });
      return;
    }
    conn.participantId = msg.participantId;
    registerParticipant(session, msg.participantId, msg.username);
    broadcast(session.code); // presence changed for everyone
    return;
  }

  // Everything below requires a bound session.
  if (!conn.code) return;
  const session = getSession(conn.code);
  if (!session) return;

  if (conn.role === 'presenter') {
    if (t === 'setSlide' && typeof msg.slide === 'number') {
      setSlide(session, msg.slide);
      broadcast(session.code);
    } else if (t === 'setPoll' && typeof msg.pollId === 'string' && typeof msg.open === 'boolean') {
      setPollOpen(session, msg.pollId, msg.open);
      broadcast(session.code);
    } else if (t === 'reset') {
      resetPolls(session);
      broadcast(session.code);
    }
    return;
  }

  if (conn.role === 'participant' && conn.participantId) {
    if (
      t === 'vote' &&
      typeof msg.pollId === 'string' &&
      (typeof msg.answer === 'string' || typeof msg.answer === 'number')
    ) {
      const result = recordVote(session, msg.pollId, conn.participantId, msg.answer);
      if (!result.ok && result.reason !== 'already-voted') {
        send(conn, { t: 'voteRejected', reason: result.reason });
        send(conn, serializeFor(conn));
      } else {
        broadcast(session.code);
      }
    }
  }
}

export function attachWebSocketHub(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '', 'http://localhost').pathname;
    } catch {
      return;
    }
    // Only claim our path; let Vite HMR (and anything else) handle the rest.
    if (pathname !== WS_PATH) return;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws: WebSocket) => {
    const conn: Conn = { ws, role: null, code: null, participantId: null, alive: true };
    ws.on('pong', () => (conn.alive = true));
    ws.on('message', (data) => {
      const text = Array.isArray(data)
        ? Buffer.concat(data).toString('utf8')
        : Buffer.isBuffer(data)
          ? data.toString('utf8')
          : Buffer.from(data).toString('utf8');
      handleMessage(conn, text);
    });
    ws.on('close', () => {
      if (conn.code) {
        const set = rooms.get(conn.code);
        if (set) {
          set.delete(conn);
          if (set.size === 0) rooms.delete(conn.code);
          else broadcast(conn.code); // presence changed
        }
      }
    });
    ws.on('error', () => ws.close());
  });

  // Heartbeat: drop dead connections so presence counts stay honest.
  const interval = setInterval(() => {
    for (const set of rooms.values()) {
      for (const conn of set) {
        if (!conn.alive) {
          conn.ws.terminate();
          continue;
        }
        conn.alive = false;
        if (conn.ws.readyState === WebSocket.OPEN) conn.ws.ping();
      }
    }
  }, 30_000);
  wss.on('close', () => clearInterval(interval));
}
