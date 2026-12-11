import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gemini } from '../src/providers/gemini.js';
import { puterProvider } from '../src/providers/puter.js';
import { classify } from '../src/providers/errors.js';
import type { Message } from '../src/types.js';
const messages: Message[] = [{ role: 'system', content: 'Help with code' }, { role: 'user', content: 'question' }, { role: 'assistant', content: 'answer' }, { role: 'user', content: 'followup' }];
test('real Gemini SDK serializes history and normalizes text', async t => {
  let payload: any;
  t.mock.method(globalThis, 'fetch', async (url: any, options: any) => {
    payload = JSON.parse(options.body);
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Generated code' }] }, finishReason: 'STOP' }] });
  });
  assert.equal(await gemini('fake-key', ['test-model']).generate('test-model', messages, new AbortController().signal), 'Generated code');
  assert.equal(payload.systemInstruction.parts[0].text, 'Help with code');
  assert.deepEqual(payload.contents.map((m: any) => [m.role, m.parts[0].text]), [['user', 'question'], ['model', 'answer'], ['user', 'followup']]);
});
test('real Gemini SDK errors classify quota with server retry information', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: 429, message: 'Quota exhausted', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '23s' }] } }, { status: 429 }));
  await assert.rejects(gemini('fake-key', ['m']).generate('m', messages, new AbortController().signal), (e: any) => e.kind === 'quota' && e.retryAfterMs === 23000);
});
test('real Gemini SDK safety metadata stops output', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }));
  await assert.rejects(gemini('fake-key', ['m']).generate('m', messages, new AbortController().signal), (e: any) => e.kind === 'safety');
});
test('real Puter initializer sends history, explicit model and normalizes text blocks', async t => {
  let payload: any;
  t.mock.method(globalThis, 'fetch', async (url: any, options: any) => {
    if (String(url).includes('/drivers/call')) payload = JSON.parse(options.body);
    return Response.json({ success: true, result: { message: { role: 'assistant', content: [{ type: 'text', text: 'Generated ' }, { type: 'text', text: 'code' }] }, finish_reason: 'stop' } });
  });
  const result = await puterProvider('fake-token', ['backup']).generate('backup', messages, new AbortController().signal);
  assert.equal(result, 'Generated code');
  assert.deepEqual(payload.args.messages, messages);
  assert.equal(payload.args.model, 'backup');
  assert.equal(payload.args.normalize, true);
});
for (const [error, kind] of [
  [{ status: 401 }, 'credentials'], [{ error: { code: 'token_auth_failed' } }, 'credentials'],
  [{ status: 402 }, 'quota'], [{ status: 404 }, 'unavailable'], [{ status: 400 }, 'invalid'],
  [{ status: 503 }, 'temporary'], [{ error: { code: 'content_filter' } }, 'safety']
] as const) test(`provider error classification ${JSON.stringify(error)}`, () => assert.equal(classify(error).kind, kind));
for (const name of ['gemini', 'puter'] as const) test(`${name} SDK aborts its HTTP transport`, async t => {
  const controller = new AbortController();
  let transportSignal: AbortSignal | undefined;
  let markStarted: () => void = () => {};
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  t.mock.method(globalThis, 'fetch', async (_url: any, options: any) => {
    transportSignal = options.signal;
    markStarted();
    return new Promise((_resolve, reject) => {
      if (options.signal.aborted) reject(options.signal.reason);
      else options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
  });
  const provider = name === 'gemini' ? gemini('fake-key', ['m']) : puterProvider('fake-token', ['m']);
  const pending = provider.generate('m', messages, controller.signal);
  await started;
  controller.abort();
  await assert.rejects(pending);
  assert.equal(transportSignal?.aborted, true);
});
test('Puter safety and authentication failures normalize without leaking diagnostics', async t => {
  let safety = true;
  t.mock.method(globalThis, 'fetch', async () => safety
    ? Response.json({ success: true, result: { message: { role: 'assistant', content: '' }, finish_reason: 'content_filter' } })
    : Response.json({ success: false, error: { code: 'token_auth_failed', message: 'secret token diagnostic' } }, { status: 401 }));
  const provider = puterProvider('fake-token', ['m']);
  await assert.rejects(provider.generate('m', messages, new AbortController().signal), (e: any) => e.kind === 'safety');
  safety = false;
  await assert.rejects(provider.generate('m', messages, new AbortController().signal), (e: any) => e.kind === 'credentials' && !e.message.includes('secret'));
});
test('Gemini preview uses v1beta while stable models use v1', async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: any) => {
    urls.push(String(url));
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] });
  });
  const p = gemini('fake-key', []);
  for (const m of ['gemini-3-flash-preview', 'gemini-3.5-flash-lite']) await p.generate(m, messages, new AbortController().signal);
  assert.match(urls[0], /\/v1beta\//);
  assert.match(urls[1], /\/v1\//);
});
