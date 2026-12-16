"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Plan } from "@/lib/types";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** 계획을 불러오고, 수정 사항을 0.5초 디바운스로 자동 저장한다 */
export function usePlan(id: string) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const pending = useRef<Partial<Plan>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedListeners = useRef(new Set<() => void>());

  useEffect(() => {
    let alive = true;
    fetch(`/api/plans/${id}`)
      .then(async (r) => {
        const j = await r.json();
        if (!alive) return;
        if (!r.ok) setLoadError(j.error ?? "불러오기 실패");
        else setPlan(j.plan);
      })
      .catch((e) => alive && setLoadError(String(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const body = pending.current;
    if (Object.keys(body).length === 0) return;
    pending.current = {};
    setSaveState("saving");
    try {
      const r = await fetch(`/api/plans/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok) {
        const issue = j.issues?.[0];
        throw new Error(issue ? `${issue.path?.join(".")}: ${issue.message}` : j.error);
      }
      setSaveState("saved");
      setSaveError(null);
      savedListeners.current.forEach((f) => f());
    } catch (e) {
      setSaveState("error");
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  }, [id]);

  const update = useCallback(
    (patch: Partial<Plan>, opts?: { immediate?: boolean }) => {
      setPlan((p) => (p ? { ...p, ...patch } : p));
      pending.current = { ...pending.current, ...patch };
      if (timer.current) clearTimeout(timer.current);
      if (opts?.immediate) void flush();
      else timer.current = setTimeout(() => void flush(), 500);
    },
    [flush],
  );

  // 페이지를 떠날 때 남은 변경 저장
  useEffect(() => {
    const onHide = () => {
      if (Object.keys(pending.current).length === 0) return;
      navigator.sendBeacon?.(
        `/api/plans/${id}/beacon`,
        new Blob([JSON.stringify(pending.current)], { type: "application/json" }),
      );
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void flush();
    };
  }, [id, flush]);

  /** 저장이 끝날 때마다 호출될 콜백 등록 (검색 결과 재필터링 등에 사용) */
  const onSaved = useCallback((f: () => void) => {
    savedListeners.current.add(f);
    return () => {
      savedListeners.current.delete(f);
    };
  }, []);

  return { plan, loadError, saveState, saveError, update, flush, onSaved };
}
