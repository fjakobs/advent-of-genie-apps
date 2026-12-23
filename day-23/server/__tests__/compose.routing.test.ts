import { describe, expect, it } from 'vitest';
import { bindingFor } from '../routing/config';
import { PLAN_SCHEMA, jsonSchemaOf, ArrangementPlan } from '../../shared/compose/plan';

describe('Compose task routing', () => {
  it('routes conversation, band choice and arranging to the specified models and efforts', () => {
    expect(bindingFor('chat.turn')).toMatchObject({ model: 'system.ai.gpt-6-2-sol', effort: 'low' });
    expect(bindingFor('band.select')).toMatchObject({ model: 'system.ai.gpt-6-2-sol', effort: 'medium' });
    expect(bindingFor('music.arrange')).toMatchObject({ model: 'system.ai.gpt-6-3-astra', effort: 'high' });
  });

  it('sends the arranger a strict-compatible schema', () => {
    const s = JSON.stringify(jsonSchemaOf('arrangement', ArrangementPlan).schema);
    expect(s).not.toMatch(/"oneOf"|exclusiveMinimum|exclusiveMaximum/);
    expect(PLAN_SCHEMA).toBe('caroloke.arrangement/1');
  });
});
