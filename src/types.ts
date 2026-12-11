export interface Message { role: 'system' | 'user' | 'assistant'; content: string }
export interface Input { messages: Message[]; format: 'json' | 'text'; model?: string }
export interface RequestLimits { rpm: number; rpd: number }
export interface QuotaEstimate {
  source: 'local-estimate'; scope: 'instance'; trackedSince: string;
  requestsPerMinute: { limit: number; observed: number; estimatedRemaining: number };
  requestsPerDay: { limit: number; observed: number; estimatedRemaining: number; resetTimezone: string };
  remainingInputTokens: null; caveat: string;
}
export interface Result { response: string; provider: string; model: string; quota?: QuotaEstimate | null }
export type FailureKind = 'quota' | 'temporary' | 'unavailable' | 'credentials' | 'invalid' | 'safety' | 'timeout' | 'cancelled';
export class Failure extends Error {
  constructor(public kind: FailureKind, public retryAfterMs = 0) { super(kind); }
}
export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfterMs = 0) { super(message); }
}
export interface Provider { name: string; models: string[]; requestLimits?: Record<string, RequestLimits>; generate(model: string, messages: Message[], signal: AbortSignal): Promise<string> }
