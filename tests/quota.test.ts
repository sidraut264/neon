import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuotaTracker } from '../src/quota.js';
import { createRouter } from '../src/router.js';
const limits = { rpm: 15, rpd: 500 };
test('counts attempts and labels instance estimates', () => {
  const t = createQuotaTracker(); const now = Date.parse('2026-12-11T12:00:00Z');
  t.record('m', now); t.record('m', now + 1000);
  const q = t.estimate('m', limits, now + 1000);
  assert.equal(q.requestsPerMinute.estimatedRemaining, 13);
  assert.equal(q.requestsPerDay.estimatedRemaining, 498);
  assert.equal(q.source, 'local-estimate'); assert.equal(q.scope, 'instance'); assert.equal(q.remainingInputTokens, null);
  assert.equal(t.estimate('m', limits, now + 61000).requestsPerMinute.observed, 0);
});
test('daily counters reset at Pacific midnight including DST', () => {
  for (const [before, after] of [['2026-12-11T07:59:59Z', '2026-12-11T08:00:00Z'], ['2026-06-11T06:59:59Z', '2026-06-11T07:00:00Z']]) {
    const t = createQuotaTracker(); t.record('m', Date.parse(before));
    assert.equal(t.estimate('m', limits, Date.parse(after)).requestsPerDay.observed, 0);
    t.record('m', Date.parse(after)); assert.equal(t.estimate('m', limits, Date.parse(after)).requestsPerDay.observed, 1);
  }
});
test('never returns negative estimates and keeps models separate', () => {
  const t = createQuotaTracker(); for (let n=0; n<20; n++) t.record('a', 0);
  assert.equal(t.estimate('a', { rpm: 1, rpd: 1 }, 0).requestsPerDay.estimatedRemaining, 0);
  assert.equal(t.estimate('b', limits, 0).requestsPerDay.estimatedRemaining, 500);
});
test('router returns quota metadata for successful configured models', async () => {
  const router = createRouter([{ name: 'gemini', models: ['m'], requestLimits: { m: limits }, generate: async () => 'ok' }], { log: () => {} });
  const result = await router([{ role: 'user', content: 'hi' }], new AbortController().signal);
  assert.equal(result.quota?.requestsPerDay.estimatedRemaining, 499);
});
