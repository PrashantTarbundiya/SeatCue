import { useEffect, useState } from 'react';

const MAX_RECHECK_INTERVAL_MS = 15_000;
const MIN_DEADLINE_DELAY_MS = 50;

/**
 * Tracks the current epoch time and schedules re-evaluation when the next
 * event start deadline arrives or when the tab regains focus.
 */
export function useNow(deadlinesIso: readonly string[]): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const deadlinesKey = deadlinesIso.join('|');

  useEffect(() => {
    const syncNow = () => {
      setNowMs(Date.now());
    };

    const current = Date.now();
    let earliestFutureMs: number | null = null;

    if (deadlinesKey.length > 0) {
      for (const iso of deadlinesKey.split('|')) {
        const parsed = Date.parse(iso);
        if (Number.isFinite(parsed) && parsed > current) {
          if (earliestFutureMs === null || parsed < earliestFutureMs) {
            earliestFutureMs = parsed;
          }
        }
      }
    }

    const delayMs =
      earliestFutureMs !== null
        ? Math.min(MAX_RECHECK_INTERVAL_MS, Math.max(MIN_DEADLINE_DELAY_MS, earliestFutureMs - current + 50))
        : MAX_RECHECK_INTERVAL_MS;

    const timerId = globalThis.setTimeout(syncNow, delayMs);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };

    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      globalThis.clearTimeout(timerId);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [deadlinesKey, nowMs]);

  return nowMs;
}
