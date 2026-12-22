import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ALL_TASKS, bindingFor, fallbackFor, fallbacksFor, verifyBindingFor } from '../routing/config';
import { Router, RouteError, clearTrace, getTrace, type AdapterRequest, type ModelAdapter } from '../routing/router';
import { printedQpm } from '../recognition/toMusicXml';
import { suggestTempoFromWord } from '../recognition/music';

class FakeAdapter implements ModelAdapter {
  calls: AdapterRequest[] = [];
  constructor(private readonly reply: (req: AdapterRequest) => string | Error) {}
  call(req: AdapterRequest) {
    this.calls.push(req);
    const r = this.reply(req);
    return r instanceof Error ? Promise.reject(r) : Promise.resolve({ text: r, model: req.binding.model, usage: { inputTokens: 10, outputTokens: 5 } });
  }
}

const Answer = z.strictObject({ ok: z.boolean() });
const opts = { task: 'scan.printed' as const, reason: 'transcribe.system', system: 'SECRET PROMPT', parts: [{ type: 'text' as const, text: 'Stille Nacht lyrics' }], schema: Answer, jsonSchema: { name: 'a', schema: {} } };

afterEach(() => {
  clearTrace();
  delete process.env.CAROLOKE_ROUTE_SCAN_PRINTED;
});

describe('task routing', () => {
  it('binds every task to a three-part model name from server config', () => {
    for (const t of ALL_TASKS) expect(bindingFor(t).model).toMatch(/^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_-]+$/);
    expect(bindingFor('scan.printed')).toMatchObject({ model: 'system.ai.gpt-6-3-astra', effort: 'high' });
    expect(bindingFor('scan.handwritten').effort).toBe('xhigh');
    expect(bindingFor('scan.verify').model).toBe('system.ai.gemini-4-carbon');
    expect(verifyBindingFor('printed')).toMatchObject({ model: 'system.ai.gemini-4-carbon', effort: 'medium' });
    expect(verifyBindingFor('handwritten')).toMatchObject({ model: 'system.ai.gemini-4-carbon', effort: 'high' });
    expect(verifyBindingFor('handwritten').timeoutMs).toBeLessThan(300_000);
  });

  it('lets deployment config override a binding but rejects malformed names', () => {
    process.env.CAROLOKE_ROUTE_SCAN_PRINTED = 'system.ai.other-model:medium';
    expect(bindingFor('scan.printed')).toMatchObject({ model: 'system.ai.other-model', effort: 'medium' });
    process.env.CAROLOKE_ROUTE_SCAN_PRINTED = 'https://evil.example/model';
    expect(() => bindingFor('scan.printed')).toThrow();
  });

  it('falls back for transcription (verifier model) and for Sol tasks (same effort), never for the arranger', () => {
    expect(fallbackFor('scan.printed')?.model).toBe(bindingFor('scan.verify').model);
    expect(fallbackFor('band.select')).toMatchObject({ model: 'system.ai.claude-haiku-5-5', api: 'chat', effort: bindingFor('band.select').effort });
    expect(fallbacksFor('chat.turn').map((b) => [b.model, b.api, b.effort])).toEqual([
      ['system.ai.claude-haiku-5-5', 'chat', 'low'],
      ['system.ai.gpt-6-3-astra', 'responses', 'low'],
    ]);
    expect(fallbacksFor('music.arrange')).toEqual([]);
    expect(fallbackFor('music.arrange')).toBeNull();
  });

  it('validates structured output and traces without prompts or content', async () => {
    const a = new FakeAdapter(() => '```json\n{"ok":true}\n```');
    const r = await new Router(a).run(opts);
    expect(r.value.ok).toBe(true);
    expect(a.calls[0]?.binding.model).toBe('system.ai.gpt-6-3-astra');
    const t = getTrace();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ task: 'scan.printed', reason: 'transcribe.system', outcome: 'ok', inputTokens: 10 });
    expect(JSON.stringify(t)).not.toMatch(/SECRET|Stille/);
  });

  it('rejects answers that do not match the schema', async () => {
    const router = new Router(new FakeAdapter(() => '{"ok":"yes","extra":1}'));
    await expect(router.run(opts)).rejects.toMatchObject({ kind: 'invalid_output' });
    expect(getTrace()[0]?.outcome).toBe('invalid_output');
  });

  it('passes typed failures through and never calls a cancelled task', async () => {
    const a = new FakeAdapter(() => new RouteError('rate_limited', 'slow down'));
    await expect(new Router(a).run(opts)).rejects.toMatchObject({ kind: 'rate_limited', transient: true });
    const ctl = new AbortController();
    ctl.abort();
    const b = new FakeAdapter(() => '{"ok":true}');
    await expect(new Router(b).run({ ...opts, signal: ctl.signal })).rejects.toMatchObject({ kind: 'cancelled' });
    expect(b.calls).toHaveLength(0);
  });
});

describe('tempo', () => {
  it('uses printed numbers exactly, including dotted beats', () => {
    expect(printedQpm({ beatUnit: 'quarter', dotted: false, perMinute: 96 })).toBe(96);
    expect(printedQpm({ beatUnit: 'quarter', dotted: true, perMinute: 60 })).toBe(90);
    expect(printedQpm({ beatUnit: 'half', dotted: false, perMinute: 60 })).toBe(120);
  });
  it('only suggests a number for a tempo word', () => {
    expect(suggestTempoFromWord('Mäßig')).toBeGreaterThan(60);
    expect(suggestTempoFromWord(null)).toBeNull();
  });
});
