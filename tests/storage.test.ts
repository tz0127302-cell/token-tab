import { describe, expect, it } from 'vitest';
import { sanitizePersisted } from '../src/storage';

describe('saved price book', () => {
  it('drops bad overrides and refuses to let a custom row impersonate a published id', () => {
    const saved = sanitizePersisted({
      overrides: {
        'openai-gpt-6.2-sol': { input: '2.5', cached: '0.2', output: '11', cacheWrite5m: null, cacheWrite1h: null },
        'not-a-model': { input: '1', output: '1', cached: null, cacheWrite5m: null, cacheWrite1h: null },
        'openai-gpt-5': { input: 'nope', output: '1', cached: null, cacheWrite5m: null, cacheWrite1h: null },
      },
      custom: [
        {
          id: 'openai-gpt-5',
          name: 'Spoof',
          verified: true,
          input: '1',
          output: '1',
          cached: null,
          cacheWrite5m: null,
          cacheWrite1h: null,
          sourceUrl: 'https://evil.example',
        },
        {
          id: 'custom-desk',
          name: 'Desk model',
          verified: true,
          input: '0.5',
          output: '1.5',
          cached: '0.1',
          cacheWrite5m: '',
          cacheWrite1h: null,
          asOf: '2026-11-28',
        },
      ],
      session: { tabDate: '2026-02-31', note: 'kept', sample: false, primaryId: 'deepseek-flash-offpeak' },
    });
    expect(saved.overrides['not-a-model']).toBeUndefined();
    expect(saved.overrides['openai-gpt-5']).toBeUndefined();
    expect(saved.overrides['openai-gpt-6.2-sol']?.input).toBe('2.5');
    expect(saved.custom.map((model) => model.id).sort()).toEqual(['custom-desk', 'custom-openai-gpt-5']);
    for (const model of saved.custom) {
      expect(model.verified).toBe(false);
      expect(model.apiId).toBe('');
      expect(model.sourceUrl).toBe('');
      expect(model.sourceLabel).toBe('This browser');
    }
    expect(saved.session?.tabDate).toBe('');
    expect(saved.session?.note).toBe('kept');
  });
});
