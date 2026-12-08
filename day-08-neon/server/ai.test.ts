import { afterEach, describe, expect, test, vi } from 'vitest';
import { askAboutImage, chat, generateImage } from './ai.js';

afterEach(() => { vi.unstubAllGlobals(); delete process.env.NEON_AI_GATEWAY_BASE_URL; delete process.env.NEON_AI_GATEWAY_TOKEN; });
describe('Neon AI Gateway', () => {
  test('sends chat and vision input to the configured gateway and handles typed text', async () => {
    process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
    process.env.NEON_AI_GATEWAY_TOKEN = 'test';
    const stub = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: [{ type: 'reasoning' }, { type: 'text', text: 'answer' }] } }] }), { status: 200 }));
    vi.stubGlobal('fetch', stub);
    expect(await chat([{ role: 'user', content: 'hello' }])).toBe('answer');
    expect(await askAboutImage('describe', 'data:image/png;base64,YQ==')).toBe('answer');
    expect(stub.mock.calls[0]?.[0]).toBe('https://gateway.example/v1/chat/completions');
    expect(JSON.parse(stub.mock.calls[0]![1].body).model).toBe('gpt-5-5');
    const body = JSON.parse(stub.mock.calls[1]![1].body);
    expect(body.model).toBe('gpt-5-5');
    expect(body.messages[0].content[1].image_url.url).toBe('data:image/png;base64,YQ==');
  });
  test('extracts generated image blocks', async () => {
    process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
    process.env.NEON_AI_GATEWAY_TOKEN = 'test';
    const stub = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,YQ==' } }] } }] }), { status: 200 }));
    vi.stubGlobal('fetch', stub);
    expect(await generateImage('create', [])).toBe('data:image/png;base64,YQ==');
    expect(JSON.parse(stub.mock.calls[0]![1].body).model).toBe('gemini-nano-banana-2-1');
  });
});
