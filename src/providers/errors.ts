import { Failure } from '../types.js';
export function classify(error: unknown): Failure {
  if (error instanceof Failure) return error;
  const e = error as any;
  const status = Number(e?.status ?? e?.statusCode ?? e?.error?.status ?? e?.error?.statusCode);
  const code = String(e?.code ?? e?.error?.code ?? '').toLowerCase();
  // Only inspect provider diagnostics; never expose or log them.
  const message = String(e?.message ?? e?.error?.message ?? '').toLowerCase();
  let details = e?.error?.details ?? e?.details;
  try { details ??= JSON.parse(e?.message)?.error?.details; } catch { /* not JSON */ }
  const retry = Array.isArray(details) ? details.find((d: any) => d.retryDelay)?.retryDelay : undefined;
  const seconds = typeof retry === 'string' && /^\d+(\.\d+)?s$/.test(retry) ? parseFloat(retry) : 0;
  if (status === 402 || status === 429 || /quota|rate.limit|insufficient.funds|insufficient.balance|usage.limit/.test(code + ' ' + message)) return new Failure('quota', Math.min(seconds * 1000 || 60_000, 86_400_000));
  if (/safety|content.filter|moderation|prohibited/.test(code + ' ' + message)) return new Failure('safety');
  if (status === 401 || status === 403 || /auth|invalid.api.key|permission.denied/.test(code + ' ' + message)) return new Failure('credentials');
  if (status === 404 || /model.not.found|model.not.available|unsupported.model/.test(code + ' ' + message)) return new Failure('unavailable');
  if (status === 400 || status === 422) return new Failure('invalid');
  return new Failure('temporary', Math.min(seconds * 1000, 86_400_000));
}
