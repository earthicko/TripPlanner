"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SourceStatus } from "@/lib/types";

export interface OffersResponse<T> {
  offers: T[];
  totalCount: number;
  queryError: string | null;
  statuses: SourceStatus[];
  refreshed?: SourceStatus[];
  error?: string;
}

/** 캐시된 검색 결과를 불러오고 "갱신"(크롤링)을 실행한다 */
export function useOffers<T, R extends OffersResponse<T>>(
  planId: string,
  kind: "flights" | "stays",
  flush: () => Promise<void>,
  onSaved: (f: () => void) => () => void,
) {
  const [data, setData] = useState<R | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<SourceStatus[] | null>(null);
  const reqSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++reqSeq.current;
    try {
      const r = await fetch(`/api/plans/${planId}/${kind}`);
      const j = (await r.json()) as R;
      if (seq === reqSeq.current) setData(j);
    } catch (e) {
      setError(String(e));
    }
  }, [planId, kind]);

  useEffect(() => {
    void load();
    return onSaved(() => void load());
  }, [load, onSaved]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      await flush(); // 크롤링 전에 최신 조건을 서버에 저장
      const r = await fetch(`/api/plans/${planId}/${kind}`, { method: "POST" });
      const j = (await r.json()) as R;
      if (r.status === 400) {
        setError(j.error ?? "검색 조건 오류");
        return;
      }
      ++reqSeq.current;
      setData(j);
      setLastRefresh(j.refreshed ?? null);
    } catch (e) {
      setError(String(e));
    } finally {
      setRefreshing(false);
    }
  }, [planId, kind, flush]);

  return { data, refreshing, error, refresh, reload: load, lastRefresh };
}
