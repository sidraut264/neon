import { selectProviders } from './models.js';
import { createQuotaTracker } from './quota.js';
import { Failure, HttpError, type Message, type Provider, type Result } from './types.js';
import { classify } from './providers/errors.js';
export interface RouterOptions { overallMs?: number; attemptMs?: number; log?: (event: object) => void; now?: () => number }
export function createRouter(providers: Provider[], options: RouterOptions = {}) {
  const cooldowns = new Map<string, number>();
  const quotaTracker = createQuotaTracker();
  const now = options.now ?? Date.now;
  return async (messages: Message[], signal: AbortSignal, selectedModel?: string): Promise<Result> => {
    const selectedProviders = selectProviders(providers, selectedModel);
    const deadline = now() + (options.overallMs ?? 240_000);
    const log = options.log ?? (event => console.info(JSON.stringify(event)));
    let credentials = false, timedOut = false, earliestRetry = Infinity;
    let eligible = 0;
    if (!providers.length) throw new HttpError(503, 'CONFIGURATION_ERROR', 'No providers are configured.');
    for (const provider of selectedProviders) {
      for (const model of provider.models) {
        if (signal.aborted) throw new HttpError(499, 'CANCELLED', 'Request cancelled.');
        if (now() >= deadline) throw new HttpError(504, 'TIMEOUT', 'Request deadline exceeded.');
        const key = `${provider.name}:${model}`;
        const cooldown = cooldowns.get(key) ?? 0;
        if (cooldown > now()) { earliestRetry = Math.min(earliestRetry, cooldown - now()); continue; }
        eligible++;
        const limits = provider.requestLimits?.[model];
        if (limits) quotaTracker.record(key, now());
        const controller = new AbortController();
        const cancel = () => controller.abort(new Failure('cancelled'));
        signal.addEventListener('abort', cancel, { once: true });
        const started = now();
        const timer = setTimeout(() => controller.abort(new Failure('timeout')), Math.min(options.attemptMs ?? 45_000, deadline - now()));
        let rejectAbort: (reason: unknown) => void = () => {};
        const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
        const onAbort = () => rejectAbort(controller.signal.reason);
        controller.signal.addEventListener('abort', onAbort, { once: true });
        try {
          const response = await Promise.race([provider.generate(model, messages, controller.signal), aborted]);
          if (!response.trim()) throw new Failure('temporary');
          log({ provider: provider.name, model, status: 'success', durationMs: now() - started });
          return { response, provider: provider.name, model, ...(limits ? { quota: quotaTracker.estimate(key, limits, now()) } : { quota: null }) };
        } catch (error) {
          const failure = controller.signal.aborted ? controller.signal.reason as Failure : classify(error);
          log({ provider: provider.name, model, status: failure.kind, durationMs: now() - started });
          if (signal.aborted || failure.kind === 'cancelled') throw new HttpError(499, 'CANCELLED', 'Request cancelled.');
          if (failure.kind === 'safety') throw new HttpError(422, 'SAFETY_REFUSAL', 'Provider declined this request for safety reasons.');
          if (failure.kind === 'invalid') throw new HttpError(400, 'PROVIDER_INVALID_INPUT', 'Provider rejected the request input.');
          if (failure.kind === 'credentials') { credentials = true; break; }
          if (failure.kind === 'timeout') timedOut = true;
          if (failure.retryAfterMs > 0) { cooldowns.set(key, now() + failure.retryAfterMs); earliestRetry = Math.min(earliestRetry, failure.retryAfterMs); }
          else if (cooldowns.has(key)) cooldowns.delete(key);
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', cancel);
          controller.signal.removeEventListener('abort', onAbort);
        }
      }
    }
    if (now() >= deadline || timedOut) throw new HttpError(504, 'TIMEOUT', 'No provider completed within the time limit.');
    if (credentials) throw new HttpError(503, 'CONFIGURATION_ERROR', 'Provider credentials require attention.');
    throw new HttpError(503, 'PROVIDERS_EXHAUSTED', eligible ? 'All configured models are unavailable or exhausted.' : 'All configured models are cooling down.', Number.isFinite(earliestRetry) ? earliestRetry : 0);
  };
}
