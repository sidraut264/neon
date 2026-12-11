import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../src/handler.js';
import { createRouter } from '../src/router.js';
import { HttpError, type Message } from '../src/types.js';
function setup() { const seen: Message[][] = []; const handler = createHandler(async messages => { seen.push(messages); return { response: 'hello\n```ts\nconst x=1\n```', provider: 'gemini', model: 'lite' }; }); return { handler, seen }; }
const post = (body: unknown, query = '') => new Request('http://localhost/api/chat' + query, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
test('GET decodes prompt and returns JSON with no caching', async () => {
  const { handler, seen } = setup(); const prompt = 'C++ & x?\nconst y = "✓";';
  const res = await handler(new Request('http://localhost/api/chat?chat=' + encodeURIComponent(prompt)));
  assert.equal(res.status, 200); assert.equal(seen[0][0].content, prompt);
  assert.equal((await res.json()).model, 'lite'); assert.match(res.headers.get('cache-control')!, /no-store/);
});
test('POST preserves history and multiline code', async () => {
  const { handler, seen } = setup();
  const messages = [{ role: 'system', content: 'Code assistant' }, { role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'a\nb' }];
  assert.equal((await handler(post({ messages }))).status, 200); assert.deepEqual(seen[0], messages);
});
test('plain text works for GET and POST, body or query format', async () => {
  const { handler } = setup();
  for (const req of [new Request('http://localhost/api/chat?chat=hi&format=text'), post({ chat: 'hi', format: 'text' }), post({ chat: 'hi' }, '?format=text')]) {
    const res = await handler(req); assert.match(res.headers.get('content-type')!, /text\/plain/); assert.match(await res.text(), /```ts/);
  }
});
for (const body of [{}, { chat: 'a', messages: [] }, { chat: '' }, { chat: 1 }, { messages: [] }, { messages: [{ role: 'tool', content: 'x' }] }, { messages: [{ role: 'user', content: '' }] }, { messages: [{ role: 'user', content: 'x' }, { role: 'system', content: 'late' }] }, { messages: [{ role: 'system', content: 'alone' }] }, { chat: 'x', format: 'xml' }, null, []]) test(`rejects invalid body ${JSON.stringify(body)}`, async () => {
  const { handler, seen } = setup(); const res = await handler(post(body)); assert.equal(res.status, 400); assert.equal(seen.length, 0); assert.equal((await res.json()).error.code, 'INVALID_INPUT');
});
test('malformed JSON, duplicate parameters, conflicting formats and mixed inputs fail', async () => {
  const { handler } = setup();
  const requests = [new Request('http://localhost/api/chat?chat=a&chat=b'), new Request('http://localhost/api/chat?chat=a&format=json&format=text'), post({ chat: 'a', format: 'text' }, '?format=json'), post({ chat: 'a' }, '?chat=b'), new Request('http://localhost/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })];
  for (const req of requests) assert.equal((await handler(req)).status, 400);
});
test('method, content type and size checks', async () => {
  const { handler } = setup();
  const res = await handler(new Request('http://localhost/api/chat', { method: 'DELETE' })); assert.equal(res.status, 405); assert.equal(res.headers.get('allow'), 'GET, POST');
  assert.equal((await handler(new Request('http://localhost/api/chat', { method: 'POST', body: 'x' }))).status, 415);
  assert.equal((await handler(post({ chat: 'x'.repeat(1_000_001) }))).status, 413);
});
test('errors remain structured even in text mode and hide internal details', async () => {
  const res = await createHandler(async () => { throw new Error('secret'); })(post({ chat: 'hi', format: 'text' }));
  assert.equal(res.status, 500); assert.doesNotMatch(await res.text(), /secret/);
  const retry = await createHandler(async () => { throw new HttpError(503, 'PROVIDERS_EXHAUSTED', 'Unavailable', 2500); })(post({ chat: 'hi' }));
  assert.equal(retry.headers.get('retry-after'), '3');
});
test('unconfigured service returns actionable configuration error', async () => {
  const res = await createHandler(createRouter([]))(post({ chat: 'hi' })); assert.equal(res.status, 503); assert.equal((await res.json()).error.code, 'CONFIGURATION_ERROR');
});
