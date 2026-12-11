import { createRequire } from 'node:module';
const nodeRequire = createRequire(import.meta.url);
import { Failure, type Provider } from '../types.js';
import { classify } from './errors.js';
export function puterProvider(token: string, models: string[]): Provider {
  let client: ReturnType<typeof import('@heyputer/puter.js/src/init.cjs')['init']> | undefined;
  return { name: 'puter', models, async generate(model, messages, signal) {
    let stage = 'module-load';
    try {
      // Preserve the SDK initializer's real __filename so its bundle lookup survives serverless bundling.
      const { init } = nodeRequire('@heyputer/puter.js/src/init.cjs') as typeof import('@heyputer/puter.js/src/init.cjs');
      stage = 'initialization';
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
      stage = 'generation';
      const result: any = await client.ai.chat(messages, { model, stream: false, normalize: true, signal });
      const reason = String(result?.finish_reason ?? result?.stopReason ?? '');
      if (/content_filter|safety|refusal/i.test(reason)) throw new Failure('safety');
      const content = result?.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content)
        ? content.filter((p: any) => p.type === 'text').map((p: any) => p.text).join('') : '';
      if (!text.trim()) throw new Failure('temporary');
      return text;
    } catch (error) {
      const e = error as { name?: string; code?: string; status?: number; message?: string; stack?: string };
      const safeCodes = ['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ENOENT', 'EAI_AGAIN', 'ENOTFOUND', 'SELF_SIGNED_CERT_IN_CHAIN'];
      const signature = ['bundle not found', 'Dynamic require', 'require() of ES Module', 'Cannot find module', 'Cannot find package', 'Code generation from strings'].find(value => e?.message?.includes(value));
      console.info(JSON.stringify({ provider: 'puter', stage, signature, errorName: ['Error', 'TypeError', 'ReferenceError', 'SyntaxError'].includes(e?.name ?? '') ? e.name : 'ProviderError', code: safeCodes.includes(e?.code ?? '') ? e.code : undefined, status: typeof e?.status === 'number' ? e.status : undefined }));
      throw classify(error);
    }
  } };
}
