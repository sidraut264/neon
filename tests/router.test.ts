import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/router.js';
import { Failure, HttpError, type Provider, type Message } from '../src/types.js';
const messages: Message[] = [{ role: 'system', content: 'Help with code' }, { role: 'user', content: 'const x = 1;\nExplain x' }];
const signal = () => new AbortController().signal;
const quiet = { log: () => {} };
const provider = (name: string, models: string[], generate: Provider['generate']): Provider => ({ name, models, generate });
const code = (value: string) => (error: unknown) => error instanceof HttpError && error.code === value;
test('Gemini success reports selected model and preserves input', async () => {
  const router = createRouter([provider('gemini', ['lite'], async (_, input) => { assert.equal(input, messages); return 'answer'; })], quiet);
  assert.deepEqual(await router(messages, signal()), { response: 'answer', provider: 'gemini', model: 'lite', quota: null });
});
test('quota switches models, then Puter, preserving all messages', async () => {
  const attempts: string[] = [];
  const generate: Provider['generate'] = async (model, input) => { assert.equal(input, messages); attempts.push(model); if (model !== 'backup') throw new Failure('quota', 1000); return 'code'; };
  const router = createRouter([provider('gemini', ['lite', 'strong'], generate), provider('puter', ['backup'], generate)], quiet);
  assert.equal((await router(messages, signal())).provider, 'puter');
  assert.deepEqual(attempts, ['lite', 'strong', 'backup']);
});
for (const kind of ['temporary', 'unavailable'] as const) test(`${kind} advances to next model`, async () => {
  const router = createRouter([provider('gemini', ['a', 'b'], async model => { if (model === 'a') throw new Failure(kind); return 'ok'; })], quiet);
  assert.equal((await router(messages, signal())).model, 'b');
});
for (const [kind, expected] of [['safety', 'SAFETY_REFUSAL'], ['invalid', 'PROVIDER_INVALID_INPUT']] as const) test(`${kind} stops fallback`, async () => {
  let calls = 0;
  const router = createRouter([provider('gemini', ['a', 'b'], async () => { calls++; throw new Failure(kind); })], quiet);
  await assert.rejects(router(messages, signal()), code(expected)); assert.equal(calls, 1);
});
test('bad credentials skip all remaining models of the provider', async () => {
  let calls = 0;
  const router = createRouter([provider('gemini', ['a', 'b'], async () => { calls++; throw new Failure('credentials'); }), provider('puter', ['c'], async () => 'ok')], quiet);
  assert.equal((await router(messages, signal())).provider, 'puter'); assert.equal(calls, 1);
});
test('missing and invalid credentials return sanitized configuration errors', async () => {
  await assert.rejects(createRouter([], quiet)(messages, signal()), code('CONFIGURATION_ERROR'));
  await assert.rejects(createRouter([provider('gemini', ['a'], async () => { throw new Failure('credentials'); })], quiet)(messages, signal()), code('CONFIGURATION_ERROR'));
});
test('cooldowns honor retry delay and expire without persistent storage', async () => {
  let now = 0, calls = 0;
  const router = createRouter([provider('gemini', ['a'], async () => { calls++; throw new Failure('quota', 2000); })], { ...quiet, now: () => now });
  await assert.rejects(router(messages, signal()), code('PROVIDERS_EXHAUSTED'));
  await assert.rejects(router(messages, signal()), (e: any) => e.retryAfterMs === 2000);
  assert.equal(calls, 1); now = 2001;
  await assert.rejects(router(messages, signal()), code('PROVIDERS_EXHAUSTED')); assert.equal(calls, 2);
});
test('attempt timeout aborts transport and permits fallback', async () => {
  let attemptSignal: AbortSignal | undefined;
  const router = createRouter([provider('gemini', ['a', 'b'], async (model, _, s) => { if (model === 'b') return 'ok'; attemptSignal = s; return new Promise(() => {}); })], { ...quiet, attemptMs: 10 });
  assert.equal((await router(messages, signal())).model, 'b'); assert.equal(attemptSignal?.aborted, true);
});
test('overall deadline bounds even an uncooperative adapter', async () => {
  const router = createRouter([provider('gemini', ['a', 'b'], async () => new Promise(() => {}))], { ...quiet, attemptMs: 1000, overallMs: 15 });
  await assert.rejects(router(messages, signal()), code('TIMEOUT'));
});
test('disconnect aborts current transport and stops fallback', async () => {
  const controller = new AbortController(); let calls = 0; let upstream: AbortSignal | undefined;
  const router = createRouter([provider('gemini', ['a', 'b'], async (_, __, s) => { calls++; upstream = s; return new Promise(() => {}); })], quiet);
  const pending = router(messages, controller.signal); controller.abort();
  await assert.rejects(pending, code('CANCELLED')); assert.equal(upstream?.aborted, true); assert.equal(calls, 1);
});
test('already cancelled request never invokes a provider', async () => {
  const c = new AbortController(); c.abort();
  const router = createRouter([provider('gemini', ['a'], async () => assert.fail('must not call'))], quiet);
  await assert.rejects(router(messages, c.signal), code('CANCELLED'));
});
test('logs include metadata without prompt or raw provider error', async () => {
  const events: object[] = [];
  const router = createRouter([provider('gemini', ['a'], async () => { throw new Error('secret credential and prompt'); })], { log: e => events.push(e) });
  await assert.rejects(router(messages, signal()));
  assert.doesNotMatch(JSON.stringify(events), /secret|credential|Help with code/);
});
