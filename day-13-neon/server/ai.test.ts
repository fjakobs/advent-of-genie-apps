import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Request } from 'express';
import { complete } from './ai.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('AI Gateway', () => {
  test('selects the vision and grading models without sampling parameters', async () => {
    vi.stubEnv('NEON_AI_GATEWAY_BASE_URL', 'https://gateway.example');
    vi.stubEnv('NEON_AI_GATEWAY_TOKEN', 'test');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const messages = [{ role: 'user' as const, content: 'hello' }];
    await complete({} as Request, messages, 100);
    await complete({} as Request, messages, 100, 'grader');
    const first = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const second = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(first[0]).toBe('https://gateway.example/v1/chat/completions');
    expect(JSON.parse(String(first[1].body))).toMatchObject({ model: 'claude-opus-5-5', messages });
    const grader = JSON.parse(String(second[1].body));
    expect(grader.model).toBe('claude-haiku-4-5');
    expect(grader).not.toHaveProperty('temperature');
  });
});
