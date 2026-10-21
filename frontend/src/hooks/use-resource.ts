import * as React from 'react';
import { ApiError } from '@/lib/api';

/**
 * Load something once, and again on `reload()`. Keeps the last good value
 * while a reload is in flight, so lists don't flash empty after every save.
 */
export function useResource<T>(load: () => Promise<T>, deps: React.DependencyList = []) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [tick, setTick] = React.useState(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableLoad = React.useCallback(load, deps);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    stableLoad()
      .then((value) => {
        if (cancelled) return;
        setData(value);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err : new ApiError(0, String(err?.message ?? err)));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stableLoad, tick]);

  const reload = React.useCallback(() => setTick((t) => t + 1), []);
  return { data, setData, error, loading, reload };
}
