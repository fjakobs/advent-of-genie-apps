import { describe, expect, test } from 'vitest';
import {
  extractContent,
  parseJsonObject,
  publicizeMystery,
  CAST,
  LOCATIONS,
  type Mystery,
} from './game.js';

describe('extractContent', () => {
  test('unwraps the AppKit { ok, data } serving envelope', () => {
    const result = {
      ok: true,
      data: { choices: [{ message: { role: 'assistant', content: 'hello world' } }] },
    };
    expect(extractContent(result)).toBe('hello world');
  });

  test('joins array-style content blocks (Anthropic shape)', () => {
    const result = {
      choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }],
    };
    expect(extractContent(result)).toBe('ab');
  });

  test('returns empty string for unknown shapes', () => {
    expect(extractContent({ foo: 'bar' })).toBe('');
  });
});

describe('parseJsonObject', () => {
  test('parses JSON wrapped in a ```json fence', () => {
    const raw = 'Here you go:\n```json\n{"a":1,"b":"x"}\n```\nenjoy';
    expect(parseJsonObject(raw)).toEqual({ a: 1, b: 'x' });
  });

  test('parses a bare JSON object', () => {
    expect(parseJsonObject('{"ok":true}')).toEqual({ ok: true });
  });

  test('throws when no object is present', () => {
    expect(() => parseJsonObject('no json here')).toThrow();
  });
});

describe('publicizeMystery', () => {
  const mystery: Mystery = {
    title: 'Test Case',
    intro: 'intro',
    culpritId: 'frost',
    suspects: CAST.map((c) => ({
      id: c.id,
      motive: 'SENTINEL_MOTIVE',
      publicAlibi: `${c.name} alibi`,
      secret: 'SENTINEL_SECRET',
      knowledge: 'SENTINEL_KNOWLEDGE',
      isGuilty: c.id === 'frost',
    })),
    clues: [
      { id: 'c1', locationId: 'cooling_rack', title: 'T1', text: 'text', implicatesId: 'frost', misleading: false },
      { id: 'c2', locationId: 'chimney', title: 'T2', text: 'text2', implicatesId: null, misleading: true },
    ],
    solution: { motive: 'm', howItHappened: 'h', twist: 't', revealNarrative: 'SENTINEL_REVEAL' },
  };

  test('never leaks the culprit, secrets, or clue meta to the client', () => {
    const pub = publicizeMystery('game-1', mystery);
    const serialized = JSON.stringify(pub);
    // The hidden truth values must never reach the browser.
    expect(serialized).not.toContain('SENTINEL_SECRET');
    expect(serialized).not.toContain('SENTINEL_KNOWLEDGE');
    expect(serialized).not.toContain('SENTINEL_MOTIVE');
    expect(serialized).not.toContain('SENTINEL_REVEAL');
    // Suspect ids (including the culprit's) are intentionally public — but the
    // hidden keys themselves must be absent from each suspect.
    for (const s of pub.suspects) {
      expect(Object.keys(s)).toEqual(['id', 'name', 'role', 'personality', 'publicAlibi']);
    }
  });

  test('exposes the public cast, locations, and clues grouped by location', () => {
    const pub = publicizeMystery('game-1', mystery);
    expect(pub.suspects).toHaveLength(CAST.length);
    expect(pub.locations).toHaveLength(LOCATIONS.length);
    expect(pub.cluesByLocation.cooling_rack.map((c) => c.id)).toEqual(['c1']);
    expect(pub.cluesByLocation.chimney[0].text).toBe('text2');
    expect(pub.suspects[0].publicAlibi).toContain('alibi');
  });
});
