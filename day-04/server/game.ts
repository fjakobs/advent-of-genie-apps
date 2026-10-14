import { z } from 'zod';

/**
 * "Who Stole Santa's Cookies?" — server-side mystery engine.
 *
 * A fixed cast of five quirky characters and six workshop locations give the
 * game a consistent, hand-illustrated look. For every new game the LLM is asked
 * to invent a fresh, internally-consistent whodunit on top of this cast:
 * it picks the culprit, writes motives, alibis, secrets, what each character
 * truly witnessed, the clues scattered across the workshop, and the final
 * reveal. The secret truth never leaves the server.
 */

// ----------------------------------------------------------------------------
// Fixed cast & locations (shared shape with the client, kept in sync by id)
// ----------------------------------------------------------------------------

export interface CastMember {
  id: string;
  name: string;
  role: string;
  /** Base personality the LLM must roleplay and build a motive around. */
  personality: string;
}

export interface GameLocation {
  id: string;
  name: string;
  description: string;
}

export const CAST: CastMember[] = [
  {
    id: 'jingles',
    name: 'Jingles',
    role: 'Head Elf & Cookie-Line Foreman',
    personality:
      'Hyperactive, fast-talking and jittery from far too much hot cocoa. Eager to help but easily flustered and prone to oversharing.',
  },
  {
    id: 'mrs_claus',
    name: 'Mrs. Claus',
    role: 'Master Baker of the Workshop',
    personality:
      'Warm and grandmotherly on the surface, but fiercely proud of her secret recipes and quietly competitive about her baking reputation.',
  },
  {
    id: 'comet',
    name: 'Comet',
    role: 'Lead Reindeer of the Sleigh Team',
    personality:
      'Vain, dramatic and obsessed with his figure and his public image, yet hopelessly addicted to sweet treats he pretends he never eats.',
  },
  {
    id: 'frost',
    name: 'Sir Frost',
    role: 'Yard Snowman & Night Watchman',
    personality:
      'Grumpy, extremely literal and a little slow, suspicious of absolutely everyone, and offended that no one appreciates his guarding.',
  },
  {
    id: 'tinsel',
    name: 'Tinsel',
    role: 'Workshop Bookkeeper (a crafty gnome)',
    personality:
      'Smooth-talking, calculating and evasive, always counting something, allergic to a straight answer and quietly resentful of being underpaid.',
  },
];

export const LOCATIONS: GameLocation[] = [
  {
    id: 'cooling_rack',
    name: 'The Cooling Rack',
    description:
      'The scene of the crime — an empty wire rack by the window where three dozen cookies were cooling just an hour ago.',
  },
  {
    id: 'mixing_station',
    name: "Mrs. Claus's Mixing Station",
    description: 'A flour-dusted workbench of bowls, rolling pins and well-guarded recipe cards.',
  },
  {
    id: 'chimney',
    name: 'The Great Chimney Flue',
    description: 'A soot-black brick chimney, wide enough for a certain someone — or something — to slip through.',
  },
  {
    id: 'workbench',
    name: 'The Toy Workbench',
    description: 'A cluttered bench of half-finished toys, tiny tools and curling blueprints.',
  },
  {
    id: 'stable',
    name: 'The Reindeer Stable',
    description: 'A cosy straw-filled stable that smells of hay, polish and, faintly, of gingerbread.',
  },
  {
    id: 'ledger',
    name: 'The Naughty & Nice Ledger',
    description: 'A towering book on a brass stand where every deed in the workshop is supposedly recorded.',
  },
];

const CAST_IDS = CAST.map((c) => c.id);
const LOCATION_IDS = LOCATIONS.map((l) => l.id);

// ----------------------------------------------------------------------------
// LLM output schema (the full secret truth)
// ----------------------------------------------------------------------------

const SuspectGenSchema = z.object({
  id: z.enum(CAST_IDS as [string, ...string[]]),
  motive: z.string(),
  publicAlibi: z.string(),
  secret: z.string(),
  knowledge: z.string(),
  isGuilty: z.boolean(),
});

const ClueGenSchema = z.object({
  id: z.string(),
  locationId: z.enum(LOCATION_IDS as [string, ...string[]]),
  title: z.string(),
  text: z.string(),
  implicatesId: z.string().nullish(),
  misleading: z.boolean().nullish(),
});

export const MysterySchema = z.object({
  title: z.string(),
  intro: z.string(),
  culpritId: z.enum(CAST_IDS as [string, ...string[]]),
  suspects: z.array(SuspectGenSchema).min(5),
  clues: z.array(ClueGenSchema).min(5),
  solution: z.object({
    motive: z.string(),
    howItHappened: z.string(),
    twist: z.string(),
    revealNarrative: z.string(),
  }),
});

export type Mystery = z.infer<typeof MysterySchema>;

// ----------------------------------------------------------------------------
// Public payload (what the browser is allowed to see — no culprit, no secrets)
// ----------------------------------------------------------------------------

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

export interface PublicGame {
  gameId: string;
  title: string;
  intro: string;
  suspects: PublicSuspect[];
  locations: GameLocation[];
  cluesByLocation: Record<string, PublicClue[]>;
}

export function publicizeMystery(gameId: string, m: Mystery): PublicGame {
  const suspects: PublicSuspect[] = CAST.map((c) => {
    const gen = m.suspects.find((s) => s.id === c.id);
    return {
      id: c.id,
      name: c.name,
      role: c.role,
      personality: c.personality,
      publicAlibi: gen?.publicAlibi ?? 'Claims to have been busy with holiday duties.',
    };
  });

  const cluesByLocation: Record<string, PublicClue[]> = {};
  for (const loc of LOCATIONS) cluesByLocation[loc.id] = [];
  for (const clue of m.clues) {
    const pub: PublicClue = {
      id: clue.id,
      locationId: clue.locationId,
      title: clue.title,
      text: clue.text,
    };
    (cluesByLocation[clue.locationId] ??= []).push(pub);
  }

  return {
    gameId,
    title: m.title,
    intro: m.intro,
    suspects,
    locations: LOCATIONS,
    cluesByLocation,
  };
}

// ----------------------------------------------------------------------------
// Prompt builders
// ----------------------------------------------------------------------------

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const FLAVORS = [
  'a petty rivalry over who bakes the best cookies',
  'a secret midnight snacking habit gone too far',
  'a desperate scheme to frame someone else',
  'an accident that spiralled into a cover-up',
  'a long-held grudge about being underappreciated',
  'a misguided act of so-called "quality control"',
  'a bet that got dangerously out of hand',
  'a plan to sell the famous cookies on the black market of the North Pole',
];

export function buildGenerationMessages(): ChatMessage[] {
  const castBlock = CAST.map(
    (c) => `- id "${c.id}": ${c.name}, ${c.role}. Personality: ${c.personality}`,
  ).join('\n');
  const locBlock = LOCATIONS.map((l) => `- id "${l.id}": ${l.name} — ${l.description}`).join('\n');
  const flavor = FLAVORS[Math.floor(Math.random() * FLAVORS.length)];
  const seed = Math.random().toString(36).slice(2, 8);

  const system = `You are the game master for a playful, funny Christmas whodunit called "Who Stole Santa's Cookies?". Santa's three dozen freshly baked cookies vanished from the workshop cooling rack. Invent a complete, internally-consistent mystery. You MUST respond with a single valid JSON object and NOTHING else — no prose, no markdown fences.`;

  const user = `Create a brand-new mystery (variation seed: ${seed}). This time, lean the culprit's true motive toward: ${flavor}.

THE FIXED CAST (use these exact ids):
${castBlock}

THE FIXED LOCATIONS (clues must use these exact ids):
${locBlock}

Design rules:
- Choose EXACTLY ONE culprit. Set "culpritId" and make only that suspect's "isGuilty" true; all others false.
- Give every one of the five suspects: a plausible "motive" (why they COULD have done it), a "publicAlibi" (what they tell the detective), a juicy "secret" (something they are hiding — for innocents it is usually embarrassing but unrelated to the theft; for the culprit it ties to the crime), and "knowledge" (what this character TRULY witnessed or knows that is relevant and consistent with the solution).
- Write 6 to 9 "clues" spread across different locations. Some clues truthfully point toward the culprit, at least two are red herrings that misleadingly implicate innocent suspects, and some set the scene. Each clue has a short "title" and a vivid, funny "text" (1-2 sentences). Use "implicatesId" (a suspect id or null) and "misleading" (true/false) to label them for the game engine.
- Keep everything consistent: the clues, the culprit's knowledge/secret, and the solution must all line up.
- Tone: lighthearted, witty, a little absurd, family-friendly. Give the mystery a fun "title" and a 2-3 sentence "intro" that sets the scene.
- "solution" must contain: "motive" (the real why), "howItHappened" (the method), "twist" (a surprising, funny turn), and "revealNarrative" (a dramatic, humorous 3-5 sentence grand reveal naming the culprit).

Respond with JSON exactly matching this shape:
{
  "title": string,
  "intro": string,
  "culpritId": string,
  "suspects": [{ "id": string, "motive": string, "publicAlibi": string, "secret": string, "knowledge": string, "isGuilty": boolean }],
  "clues": [{ "id": string, "locationId": string, "title": string, "text": string, "implicatesId": string|null, "misleading": boolean }],
  "solution": { "motive": string, "howItHappened": string, "twist": string, "revealNarrative": string }
}`;

  // The serving endpoint's schema only models user/assistant roles, so we fold
  // the system framing into a single leading user message.
  return [{ role: 'user', content: `${system}\n\n${user}` }];
}

function buildInterrogationSystem(m: Mystery, suspectId: string): string {
  const cast = CAST.find((c) => c.id === suspectId);
  const gen = m.suspects.find((s) => s.id === suspectId);
  if (!cast || !gen) throw new Error('Unknown suspect');

  const guiltyBlock = gen.isGuilty
    ? `IMPORTANT: YOU are the one who stole the cookies — but you must NEVER confess. Act innocent, lean on your alibi, deflect blame (ideally toward someone else), and get a touch too defensive or oddly specific. If the detective presses you hard with real evidence you may nervously let a small inconsistency slip, but you never directly admit guilt.`
    : `You are INNOCENT of the cookie theft. Be genuinely helpful about what you truly witnessed, but you are protective of your personal secret and will dodge or get flustered if the detective digs into it.`;

  return `You are ${cast.name}, the ${cast.role}, a character in a playful Christmas whodunit about who stole Santa's freshly baked cookies from the workshop cooling rack.

Your personality: ${cast.personality}
Your public alibi: ${gen.publicAlibi}
What you actually know (this is TRUE and consistent): ${gen.knowledge}
A personal secret you are hiding: ${gen.secret}

${guiltyBlock}

Rules of the roleplay:
- Always stay fully in character as ${cast.name}. Speak in the first person.
- Keep replies short: 1 to 3 sentences, full of festive flavour and your personality.
- Never break character, never mention being an AI or a model, and never output JSON or bullet lists. A short italic action beat like *fidgets nervously* is welcome for flavour.
- Never reveal the full solution of the mystery or who the real culprit is.
- If the detective asks about something your character would not plausibly know, say so in character.
- Be funny.`;
}

/**
 * Builds the interrogation message list. The character framing is folded into
 * the first user turn (the schema only allows user/assistant roles).
 */
export function buildInterrogationMessages(
  m: Mystery,
  suspectId: string,
  turns: ChatMessage[],
): ChatMessage[] {
  const system = buildInterrogationSystem(m, suspectId);
  if (turns.length === 0) {
    return [{ role: 'user', content: system }];
  }
  const [first, ...rest] = turns;
  const merged: ChatMessage = {
    role: 'user',
    content: `${system}\n\n----\n\nThe detective asks: ${first.content}`,
  };
  return [merged, ...rest];
}

export function buildAccusationMessages(m: Mystery, accusedId: string, reasoning: string): ChatMessage[] {
  const accused = CAST.find((c) => c.id === accusedId);
  const culprit = CAST.find((c) => c.id === m.culpritId);
  const truthBlock = m.suspects
    .map((s) => {
      const c = CAST.find((x) => x.id === s.id);
      return `- ${c?.name} (${s.id}): ${s.isGuilty ? 'GUILTY — the real thief' : 'innocent'}. Motive: ${s.motive}. Secret: ${s.secret}.`;
    })
    .join('\n');

  const system = `You are the game master and judge for the Christmas whodunit "Who Stole Santa's Cookies?". You evaluate the detective's accusation fairly but with warm, dramatic, funny flair. Respond with a single valid JSON object and NOTHING else.`;

  const user = `THE TRUTH (secret):
The real culprit is ${culprit?.name} (${m.culpritId}).
${truthBlock}

Real motive: ${m.solution.motive}
How it happened: ${m.solution.howItHappened}
Twist: ${m.solution.twist}
Grand reveal: ${m.solution.revealNarrative}

THE DETECTIVE'S ACCUSATION:
They accuse ${accused?.name} (${accusedId}).
Their reasoning: "${reasoning || '(no reasoning given)'}"

Judge it. Return JSON exactly:
{
  "correct": boolean,            // true only if they accused ${m.culpritId}
  "score": number,               // 0-100, how good their REASONING was given the real evidence (even if the culprit guess is wrong, reward sound logic)
  "verdict": string,             // a short, punchy dramatic headline (max ~8 words)
  "feedback": string,            // 2-4 sentences evaluating their theory against what really happened, in character as a theatrical judge
  "reveal": string               // the grand reveal: a funny, dramatic 3-5 sentence account of what REALLY happened, naming the true culprit and their motive and the twist
}`;

  return [{ role: 'user', content: `${system}\n\n${user}` }];
}

// ----------------------------------------------------------------------------
// LLM response parsing helpers
// ----------------------------------------------------------------------------

/** Normalizes a `content` field that may be a string or an array of blocks. */
function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === 'string') return block;
        if (block && typeof block === 'object') {
          const b = block as Record<string, unknown>;
          if (typeof b.text === 'string') return b.text;
          if (typeof b.content === 'string') return b.content;
        }
        return '';
      })
      .join('');
  }
  return '';
}

/** Extracts assistant text content from the various serving response shapes. */
export function extractContent(result: unknown): string {
  if (typeof result === 'string') return result;
  if (result && typeof result === 'object') {
    let r = result as Record<string, unknown>;
    // AppKit's serving proxy wraps the endpoint response as { ok, data }.
    if (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) {
      r = r.data as Record<string, unknown>;
    }
    const choices = r.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown>;
      const msg = first.message as Record<string, unknown> | undefined;
      const fromMsg = contentToText(msg?.content);
      if (fromMsg) return fromMsg;
      if (typeof first.text === 'string') return first.text;
      const delta = first.delta as Record<string, unknown> | undefined;
      const fromDelta = contentToText(delta?.content);
      if (fromDelta) return fromDelta;
    }
    const message = r.message as Record<string, unknown> | undefined;
    const fromTop = contentToText(message?.content);
    if (fromTop) return fromTop;
    const fromContent = contentToText(r.content);
    if (fromContent) return fromContent;
    // Anthropic-native shape: { content: [{type:'text', text}] } handled above.
    // Databricks { predictions: [...] } fallback:
    if (Array.isArray(r.predictions) && r.predictions.length > 0) {
      return contentToText(r.predictions[0]);
    }
  }
  return '';
}

/** Pulls the first balanced JSON object out of a possibly fenced string. */
export function parseJsonObject(raw: string): unknown {
  let text = raw.trim();
  // Strip ```json ... ``` fences if present.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('No JSON object found in model response');
  }
  return JSON.parse(text.slice(start, end + 1));
}
