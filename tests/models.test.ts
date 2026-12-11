import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModelsHandler, modelOptions } from '../src/models.js';
import { createRouter } from '../src/router.js';
import { createHandler } from '../src/handler.js';
import { Failure, type Provider } from '../src/types.js';
function fixture() {
  const calls: string[] = [];
  const providers: Provider[] = [
    { name: 'gemini', models: ['lite', 'flash'], requestLimits: { lite: { rpm: 15, rpd: 500 } }, generate: async m => { calls.push(m); return 'answer'; } },
    { name: 'puter', models: ['openai/gpt', 'shared'], generate: async m => { calls.push(m); return 'answer'; } },
  ];
  return { providers, calls, handler: createHandler(createRouter(providers, { log: () => {} })) };
}
test('catalog exposes ordered usable codes and limits without credentials or generation', async () => {
  const { providers, calls } = fixture();
  const res = await createModelsHandler(providers)(new Request('http://localhost/api/models'));
  const body = await res.json();
  assert.equal(res.status, 200); assert.match(res.headers.get('cache-control')!, /no-store/);
  assert.deepEqual(body.models.map((m: any) => m.code), ['gemini:lite', 'gemini:flash', 'puter:openai/gpt', 'puter:shared']);
  assert.deepEqual(body.models.map((m: any) => m.fallbackOrder), [1, 2, 3, 4]);
  assert.deepEqual(body.models[0].configuredLimits, { rpm: 15, rpd: 500 }); assert.equal(calls.length, 0);
  assert.equal((await createModelsHandler(providers)(new Request('http://localhost/api/models', { method: 'POST' }))).status, 405);
  assert.deepEqual(modelOptions([]), []);
});
test('GET accepts catalog code and raw model ID, selecting only that model', async () => {
  for (const code of ['puter:openai/gpt', 'openai/gpt']) {
    const { handler, calls } = fixture();
    const res = await handler(new Request('http://localhost/api/chat?chat=hi&model=' + encodeURIComponent(code)));
    assert.equal(res.status, 200); assert.equal((await res.json()).model, 'openai/gpt'); assert.deepEqual(calls, ['openai/gpt']);
  }
});
test('POST accepts model in JSON or query and retains text mode', async () => {
  for (const [query, body] of [['', { chat: 'hi', model: 'gemini:flash', format: 'text' }], ['?model=gemini%3Aflash', { messages: [{ role: 'user', content: 'hi' }], format: 'text' }]] as const) {
    const { handler, calls } = fixture();
    const res = await handler(new Request('http://localhost/api/chat' + query, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    assert.equal(res.status, 200); assert.equal(await res.text(), 'answer'); assert.deepEqual(calls, ['flash']);
  }
});
test('rejects unknown, duplicate, blank, wrong-type and conflicting selections before generation', async () => {
  const { handler, calls } = fixture();
  for (const query of ['model=unknown', 'model=', 'model=lite&model=flash']) assert.equal((await handler(new Request('http://localhost/api/chat?chat=hi&' + query))).status, 400);
  for (const model of [12, null, ' ']) assert.equal((await handler(new Request('http://localhost/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat: 'hi', model }) }))).status, 400);
  const conflict = await handler(new Request('http://localhost/api/chat?model=lite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat: 'hi', model: 'flash' }) }));
  assert.equal(conflict.status, 400); assert.deepEqual(calls, []);
});
test('selected failure never falls back; automatic requests still do', async () => {
  const { providers, calls } = fixture();
  providers[0].generate = async m => { calls.push(m); throw new Failure('temporary'); };
  const handler = createHandler(createRouter(providers, { log: () => {} }));
  assert.equal((await handler(new Request('http://localhost/api/chat?chat=hi&model=gemini%3Alite'))).status, 503);
  assert.deepEqual(calls, ['lite']); calls.length = 0;
  assert.equal((await handler(new Request('http://localhost/api/chat?chat=hi'))).status, 200);
  assert.deepEqual(calls, ['lite', 'flash', 'openai/gpt']);
});
test('ambiguous raw ID requires provider-qualified code', async () => {
  const { providers } = fixture(); providers[0].models.push('shared');
  const handler = createHandler(createRouter(providers, { log: () => {} }));
  const res = await handler(new Request('http://localhost/api/chat?chat=hi&model=shared'));
  assert.equal((await res.json()).error.code, 'AMBIGUOUS_MODEL');
  assert.equal((await handler(new Request('http://localhost/api/chat?chat=hi&model=puter%3Ashared'))).status, 200);
});
