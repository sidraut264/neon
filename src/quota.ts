import type { QuotaEstimate, RequestLimits } from './types.js';
// Account-specific snapshot supplied December 11, 2026. Update when AI Studio changes.
export const geminiRequestLimits: Record<string, RequestLimits> = {
  'gemini-3.5-flash-lite': { rpm: 15, rpd: 500 },
  'gemini-3.1-flash-lite': { rpm: 15, rpd: 500 },
  'gemini-3.6-flash': { rpm: 5, rpd: 20 },
  'gemini-3.8-flash': { rpm: 5, rpd: 20 },
  'gemini-4-hydrogen': { rpm: 5, rpd: 20 },
  'gemini-3-flash-preview': { rpm: 5, rpd: 20 },
  'gemini-2.5-flash-lite': { rpm: 10, rpd: 20 },
};
const pacificDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
export function createQuotaTracker() {
  const counts = new Map<string, { day: string; daily: number; recent: number[]; since: string }>();
  return {
    record(key: string, now: number) {
      const day = pacificDay.format(now);
      const previous = counts.get(key);
      const state = previous ?? { day, daily: 0, recent: [], since: new Date(now).toISOString() };
      if (state.day !== day) { state.day = day; state.daily = 0; }
      state.daily++;
      state.recent = state.recent.filter(time => time > now - 60_000);
      state.recent.push(now);
      counts.set(key, state);
    },
    estimate(key: string, limits: RequestLimits, now: number): QuotaEstimate {
      const state = counts.get(key);
      const minute = state?.recent.filter(time => time > now - 60_000).length ?? 0;
      const daily = state?.day === pacificDay.format(now) ? state.daily : 0;
      return {
        source: 'local-estimate', scope: 'instance', trackedSince: state?.since ?? new Date(now).toISOString(),
        requestsPerMinute: { limit: limits.rpm, observed: minute, estimatedRemaining: Math.max(0, limits.rpm - minute) },
        requestsPerDay: { limit: limits.rpd, observed: daily, estimatedRemaining: Math.max(0, limits.rpd - daily), resetTimezone: 'America/Los_Angeles' },
        remainingInputTokens: null,
        caveat: 'Counts only attempts seen by this instance; excludes other usage and resets on restart. Shared quotas may reduce actual remaining allowance.',
      };
    },
  };
}
