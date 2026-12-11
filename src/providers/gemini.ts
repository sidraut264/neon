import { GoogleGenAI } from '@google/genai';
import { Failure, type Provider } from '../types.js';
import { classify } from './errors.js';
export function gemini(apiKey: string, models: string[]): Provider {
  const client = new GoogleGenAI({ apiKey });
  return { name: 'gemini', models, async generate(model, messages, signal) {
    try {
      const result = await client.models.generateContent({ model,
        contents: messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        config: { systemInstruction: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n') || undefined,
          abortSignal: signal, httpOptions: { apiVersion: model.includes("preview") ? "v1beta" : "v1", retryOptions: { attempts: 1 } } }
      });
      const reason = String(result.candidates?.[0]?.finishReason ?? '');
      if (result.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY'].includes(reason)) throw new Failure('safety');
      const text = result.text;
      if (!text?.trim()) throw new Failure('temporary');
      return text;
    } catch (error) { throw classify(error); }
  } };
}
