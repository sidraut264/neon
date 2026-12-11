import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openrouter } from '../src/providers/openrouter.js';
import { providersFromEnv } from '../src/config.js';
import { createRouter } from '../src/router.js';
import { Failure } from '../src/types.js';
const messages = [{ role: 'user' as const, content: 'Write code' }];
const signal = () => new AbortController().signal;
test('OpenRouter preserves messages, authorizes and normalizes text', async t => {
  t.mock.method(globalThis, 'fetch', async (url: any, options: any) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer fake');
    assert.deepEqual(JSON.parse(options.body), { model: 'coding:free', messages, stream: false });
    assert.equal(options.signal.aborted, false);
    return Response.json({ choices: [{ message: { content: 'code' }, finish_reason: 'stop' }] });
  });
  assert.equal(await openrouter('fake', ['coding:free']).generate('coding:free', messages, signal()), 'code');
});
for (const [status, kind] of [[401, 'credentials'], [429, 'quota'], [503, 'temporary'], [404, 'unavailable'], [400, 'invalid']] as const) test(`OpenRouter classifies HTTP ${status}`, async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message: 'sanitized' } }, { status, headers: { 'Retry-After': '7' } }));
  await assert.rejects(openrouter('fake', []).generate('m:free', messages, signal()), (e: any) => e.kind === kind && e.retryAfterMs === 7000);
});
test('OpenRouter treats HTTP 200 error envelopes and safety refusals as errors', async t => {
  let safety = false;
  t.mock.method(globalThis, 'fetch', async () => Response.json(safety ? { choices: [{ message: { refusal: 'blocked' }, finish_reason: 'content_filter' }] } : { error: { code: 429, message: 'Rate limit' } }));
  const p = openrouter('fake', []);
  await assert.rejects(p.generate('m:free', messages, signal()), (e: any) => e.kind === 'quota');
  safety = true;
  await assert.rejects(p.generate('m:free', messages, signal()), (e: any) => e.kind === 'safety');
});
test('configuration appends OpenRouter after Puter and excludes paid model IDs', () => {
  const ps = providersFromEnv({ GEMINI_API_KEY: 'fake', GEMINI_MODELS: 'g', PUTER_AUTH_TOKEN: 'fake', PUTER_MODELS: 'p', OPENROUTER_API_KEY: 'fake', OPENROUTER_MODELS: 'paid,m:free' });
  assert.deepEqual(ps.map(p => p.name), ['gemini', 'puter', 'openrouter']);
  assert.deepEqual(ps[2].models, ['m:free']);
  assert.equal(providersFromEnv({ OPENROUTER_API_KEY: 'fake', OPENROUTER_MODELS: 'paid' }).length, 0);
});
test('OpenRouter refuses paid requests without sending HTTP', async t => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('No paid HTTP requests'));
  await assert.rejects(openrouter('fake', []).generate('paid', messages, signal()), (e: any) => e.kind === 'unavailable');
});
test('router falls back from Puter to OpenRouter', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content: 'ok' } }] }));
  const route = createRouter([{ name: 'puter', models: ['p'], generate: async () => { throw new Failure('quota'); } }, openrouter('fake', ['coding:free'])], { log: () => {} });
  assert.equal((await route(messages, signal())).provider, 'openrouter');
});
test('OpenRouter transport receives cancellation', async t => {
  const c = new AbortController();
  t.mock.method(globalThis, 'fetch', async (_url: any, options: any) => {
    assert.equal(options.signal, c.signal);
    return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
  });
  const pending = openrouter('fake', []).generate('m:free', messages, c.signal); c.abort(); await assert.rejects(pending);
});
