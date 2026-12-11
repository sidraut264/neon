import { HttpError, type Provider } from './types.js';
export function modelOptions(providers: Provider[]) {
  let order = 0;
  return providers.flatMap(provider => provider.models.map(model => ({
    code: `${provider.name}:${model}`, model, provider: provider.name,
    fallbackOrder: ++order, configuredLimits: provider.requestLimits?.[model] ?? null,
  })));
}
export function selectProviders(providers: Provider[], code?: string): Provider[] {
  if (code === undefined) return providers;
  const matches = modelOptions(providers).filter(m => m.code === code || m.model === code);
  if (!matches.length) throw new HttpError(400, 'UNKNOWN_MODEL', 'Model is not configured. See /api/models for supported codes.');
  if (matches.length > 1) throw new HttpError(400, 'AMBIGUOUS_MODEL', 'Use the provider-qualified code from /api/models.');
  const match = matches[0];
  const provider = providers.find(p => p.name === match.provider)!;
  return [{ ...provider, models: [match.model] }];
}
export function createModelsHandler(providers: Provider[]) {
  return async (request: Request): Promise<Response> => {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' };
    if (request.method !== 'GET') return new Response(JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } }), { status: 405, headers: { ...headers, Allow: 'GET' } });
    return new Response(JSON.stringify({ models: modelOptions(providers), defaultMode: 'automatic-fallback', selectionMode: 'exact-model', note: 'Configured options, not a live availability check. Limits are configured snapshots, not remaining balances.' }), { headers });
  };
}
