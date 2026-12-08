import { useEffect, useRef, useState } from 'react';
import type { ParticipantState, PresenterState } from './api';

export type SocketStatus = 'connecting' | 'open' | 'notfound' | 'closed';

type HelloPresenter = { role: 'presenter'; code: string };
type HelloParticipant = {
  role: 'participant';
  code: string;
  participantId: string;
  username: string;
};
export type SocketOptions = HelloPresenter | HelloParticipant;

export type OutboundMessage =
  | { t: 'setSlide'; slide: number }
  | { t: 'setPoll'; pollId: string; open: boolean }
  | { t: 'reset' }
  | { t: 'vote'; pollId: string; answer: string | number };

type SessionState = PresenterState | ParticipantState;

type InboundMessage =
  | ({ t: 'state' } & SessionState)
  | { t: 'error'; code?: string; message?: string }
  | { t: 'voteRejected'; reason?: string };

function wsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/ws`;
}

interface SocketResult {
  status: SocketStatus;
  state: SessionState | null;
  send: (msg: OutboundMessage) => void;
}

/**
 * Maintains a resilient WebSocket to the session hub. Sends the appropriate
 * hello on (re)connect and exposes the latest server-pushed state.
 */
function useSessionSocket(opts: SocketOptions | null): SocketResult {
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [state, setState] = useState<SessionState | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Serialize opts so the effect only re-runs when the connection identity changes.
  const key = opts
    ? opts.role === 'presenter'
      ? `presenter:${opts.code}`
      : `participant:${opts.code}:${opts.participantId}:${opts.username}`
    : null;

  useEffect(() => {
    if (!opts || !key) return;
    let closedByUs = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let backoff = 500;

    const hello = () =>
      opts.role === 'presenter'
        ? { t: 'hostPresenter', code: opts.code }
        : {
            t: 'joinParticipant',
            code: opts.code,
            participantId: opts.participantId,
            username: opts.username,
          };

    const connect = () => {
      setStatus('connecting');
      const ws = new WebSocket(wsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        backoff = 500;
        setStatus('open');
        ws.send(JSON.stringify(hello()));
      };

      ws.onmessage = (ev: MessageEvent<string>) => {
        let msg: InboundMessage;
        try {
          msg = JSON.parse(ev.data) as InboundMessage;
        } catch {
          return;
        }
        if (msg.t === 'state') {
          setStatus('open');
          setState(msg);
        } else if (msg.t === 'error' && msg.code === 'not-found') {
          setStatus('notfound');
        }
      };

      ws.onclose = () => {
        if (closedByUs) return;
        setStatus('closed');
        retry = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 1.7, 5000);
      };

      ws.onerror = () => ws.close();
    };

    connect();

    return () => {
      closedByUs = true;
      if (retry) clearTimeout(retry);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (msg: OutboundMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };

  return { status, state, send };
}

export function usePresenterSocket(code: string | null) {
  const { status, state, send } = useSessionSocket(code ? { role: 'presenter', code } : null);
  return { status, state: state && state.role === 'presenter' ? state : null, send };
}

export function useParticipantSocket(code: string, participantId: string, username: string | null) {
  const { status, state, send } = useSessionSocket(
    username ? { role: 'participant', code, participantId, username } : null
  );
  return { status, state: state && state.role === 'participant' ? state : null, send };
}
