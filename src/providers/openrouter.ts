import { Failure, type Provider } from '../types.js';
import { classify } from './errors.js';
export function openrouter(apiKey: string, models: string[]): Provider {
  return { name: 'openrouter', models, async generate(model, messages, signal) {
    // Keep this adapter free-only, including explicitly selected models.
    if (!model.endsWith(':free')) throw new Failure('unavailable');
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', signal,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false }),
      });
      const body = await response.json();
      if (!response.ok || body.error) {
        const failure = classify({ status: response.ok ? body.error?.code : response.status, error: body.error });
        const retry = response.headers.get('retry-after');
        const delay = retry === null ? 0 : /^\d+(\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
        if (Number.isFinite(delay) && delay > 0) failure.retryAfterMs = Math.min(delay, 86_400_000);
        throw failure;
      }
      const choice = body.choices?.[0];
      if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) throw new Failure('safety');
      const content = choice?.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content)
        ? content.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('') : '';
      if (!text.trim()) throw new Failure('temporary');
      return text;
    } catch (error) { throw classify(error); }
  } };
}
