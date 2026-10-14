// Client-side types and fixed presentation data for "Who Stole Santa's Cookies?"
// Ids are kept in sync with server/game.ts.

export interface PublicSuspect {
  id: string;
  name: string;
  role: string;
  personality: string;
  publicAlibi: string;
}

export interface PublicClue {
  id: string;
  locationId: string;
  title: string;
  text: string;
}

export interface GameLocation {
  id: string;
  name: string;
  description: string;
}

export interface PublicGame {
  gameId: string;
  title: string;
  intro: string;
  suspects: PublicSuspect[];
  locations: GameLocation[];
  cluesByLocation: Record<string, PublicClue[]>;
}

export interface AccusationResult {
  correct: boolean;
  score: number;
  verdict: string;
  feedback: string;
  reveal: string;
  accusedId: string;
  accusedName: string;
  culpritId: string;
  culpritName: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

// ---- Fixed presentation metadata, keyed by suspect id -----------------------
export interface SuspectTheme {
  accent: string;
  bg: string;
  tagline: string;
}

export const SUSPECT_THEMES: Record<string, SuspectTheme> = {
  jingles: { accent: '#2fae7a', bg: '#0f3b2f', tagline: 'The jittery foreman' },
  mrs_claus: { accent: '#e8617a', bg: '#3a1420', tagline: 'The master baker' },
  comet: { accent: '#c89a63', bg: '#3a2a16', tagline: 'The vain reindeer' },
  frost: { accent: '#78c6e8', bg: '#123744', tagline: 'The grumpy watchman' },
  tinsel: { accent: '#b58ae0', bg: '#271a3a', tagline: 'The crafty bookkeeper' },
};

// ---- Hotspot positions over the crime-scene illustration (percentages) ------
export interface Hotspot {
  id: string;
  left: number;
  top: number;
  label: string;
}

// Positions tuned to the generated crime-scene artwork (/art/crime-scene.jpg).
export const HOTSPOTS: Hotspot[] = [
  { id: 'cooling_rack', left: 13, top: 58, label: 'Cooling Rack' },
  { id: 'ledger', left: 36, top: 46, label: 'Nice & Naughty Ledger' },
  { id: 'mixing_station', left: 40, top: 82, label: 'Mixing Station' },
  { id: 'chimney', left: 73, top: 47, label: 'Chimney Flue' },
  { id: 'stable', left: 91, top: 40, label: 'Reindeer Stable' },
  { id: 'workbench', left: 85, top: 82, label: 'Toy Workbench' },
];

// ---- API helpers ------------------------------------------------------------
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

/**
 * POST to a streamed (ndjson) endpoint. The server emits blank heartbeat lines
 * while a long LLM call runs, then a single JSON line with the result (or an
 * `{ error }` object). We read the whole body and parse the last JSON line.
 */
async function postStream<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const lastLine = text.trim().split('\n').filter(Boolean).pop() ?? '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(lastLine);
  } catch {
    throw new Error(`Unexpected response (${res.status})`);
  }
  if (parsed && typeof parsed === 'object' && 'error' in parsed) {
    throw new Error(String((parsed as { error: unknown }).error));
  }
  return parsed as T;
}

export function startNewGame(): Promise<PublicGame> {
  return postStream<PublicGame>('/api/game/new', {});
}

export function interrogate(
  gameId: string,
  suspectId: string,
  messages: ChatTurn[],
): Promise<{ reply: string }> {
  return postJson(`/api/game/${gameId}/interrogate`, { suspectId, messages });
}

export function accuse(
  gameId: string,
  suspectId: string,
  reasoning: string,
): Promise<AccusationResult> {
  return postStream<AccusationResult>(`/api/game/${gameId}/accuse`, { suspectId, reasoning });
}
