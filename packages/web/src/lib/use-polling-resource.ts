import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type PollingResourceOptions = {
  intervalMs?: number;
};

export type PollingResourceState<T> = {
  data: T | null;
  error: string | null;
  isLoading: boolean;
  lastUpdated: number | null;
  refresh: () => Promise<void>;
};

export function usePollingResource<T>(
  loader: () => Promise<T>,
  options: PollingResourceOptions = {}
): PollingResourceState<T> {
  const { intervalMs = 0 } = options;
  const loaderRef = useRef(loader);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  useEffect(() => {
    loaderRef.current = loader;
  }, [loader]);

  const refresh = useCallback(async () => {
    setIsLoading(true);

    try {
      const nextData = await loaderRef.current();
      setData(nextData);
      setError(null);
      setLastUpdated(Date.now());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível carregar os dados"
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const guardedRefresh = async () => {
      if (cancelled) {
        return;
      }

      await refresh();
    };

    void guardedRefresh();

    if (intervalMs <= 0) {
      return () => {
        cancelled = true;
      };
    }

    const interval = window.setInterval(() => {
      void guardedRefresh();
    }, intervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [intervalMs, refresh]);

  return useMemo(
    () => ({
      data,
      error,
      isLoading,
      lastUpdated,
      refresh,
    }),
    [data, error, isLoading, lastUpdated, refresh]
  );
}
