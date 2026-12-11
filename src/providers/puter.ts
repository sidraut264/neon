import { Failure, type Provider } from '../types.js';
import { classify } from './errors.js';
export function puterProvider(token: string, models: string[]): Provider {
  let client: ReturnType<typeof import('@heyputer/puter.js/src/init.cjs')['init']> | undefined;
  return { name: 'puter', models, async generate(model, messages, signal) {
    try {
      const { init } = await import('@heyputer/puter.js/src/init.cjs');
      if (!client) {
        // SDK's documented-in-source opt-out avoids unrelated filesystem/auth sockets.
        // init is synchronous; restore the process flag before yielding to another request.
        const scope = globalThis as typeof globalThis & { puter_socket_enabled?: boolean };
        const previous = scope.puter_socket_enabled;
        scope.puter_socket_enabled = false;
        try { client = init(token); }
        finally { if (previous === undefined) delete scope.puter_socket_enabled; else scope.puter_socket_enabled = previous; }
        client.disableAPILogging();
      }
      const result: any = await client.ai.chat(messages, { model, stream: false, normalize: true, signal });
      const reason = String(result?.finish_reason ?? result?.stopReason ?? '');
      if (/content_filter|safety|refusal/i.test(reason)) throw new Failure('safety');
      const content = result?.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content)
        ? content.filter((p: any) => p.type === 'text').map((p: any) => p.text).join('') : '';
      if (!text.trim()) throw new Failure('temporary');
      return text;
    } catch (error) { throw classify(error); }
  } };
}
