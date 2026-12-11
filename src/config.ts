import { openrouter } from './providers/openrouter.js';
import { gemini } from './providers/gemini.js';
import { puterProvider } from './providers/puter.js';
import { geminiRequestLimits } from './quota.js';
import type { Provider } from './types.js';
const list = (value = '') => [...new Set(value.split(',').map(s => s.trim()).filter(Boolean))];
export function providersFromEnv(env: NodeJS.ProcessEnv = process.env): Provider[] {
  const providers: Provider[] = [];
  const geminiModels = list(env.GEMINI_MODELS);
  const puterModels = list(env.PUTER_MODELS);
  if (env.GEMINI_API_KEY?.trim() && geminiModels.length) providers.push({ ...gemini(env.GEMINI_API_KEY.trim(), geminiModels), requestLimits: geminiRequestLimits });
  if (env.PUTER_AUTH_TOKEN?.trim() && puterModels.length) providers.push(puterProvider(env.PUTER_AUTH_TOKEN.trim(), puterModels));
  const openrouterModels = list(env.OPENROUTER_MODELS).filter(model => model.endsWith(':free'));
  if (env.OPENROUTER_API_KEY?.trim() && openrouterModels.length) providers.push(openrouter(env.OPENROUTER_API_KEY.trim(), openrouterModels));
  return providers;
}
