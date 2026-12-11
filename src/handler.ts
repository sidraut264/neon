import { parseInput } from './input.js';
import { HttpError, type Message, type Result } from './types.js';
export function createHandler(route: (messages: Message[], signal: AbortSignal, model?: string) => Promise<Result>) {
  return async (request: Request): Promise<Response> => {
    const headers = new Headers({ 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' });
    try {
      const input = await parseInput(request);
      const result = await route(input.messages, request.signal, input.model);
      if (input.format === 'text') { headers.set('Content-Type', 'text/plain; charset=utf-8'); return new Response(result.response, { headers }); }
      headers.set('Content-Type', 'application/json; charset=utf-8');
      return new Response(JSON.stringify(result), { headers });
    } catch (error) {
      const failure = error instanceof HttpError ? error : new HttpError(500, 'INTERNAL_ERROR', 'An internal error occurred.');
      headers.set('Content-Type', 'application/json; charset=utf-8');
      if (failure.status === 405) headers.set('Allow', 'GET, POST');
      if (failure.retryAfterMs) headers.set('Retry-After', String(Math.ceil(failure.retryAfterMs / 1000)));
      return new Response(JSON.stringify({ error: { code: failure.code, message: failure.message } }), { status: failure.status, headers });
    }
  };
}
