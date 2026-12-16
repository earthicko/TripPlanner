"use client";

import { useEffect, useState } from "react";
import { SOURCE_LABEL, type SourceStatus } from "@/lib/types";
import { Badge, Button } from "./ui";

const tone = { naver: "naver", skyscanner: "skyscanner", booking: "booking", airbnb: "airbnb" } as const;

export function SourceBadge({ source }: { source: keyof typeof tone }) {
  return <Badge tone={tone[source]}>{SOURCE_LABEL[source]}</Badge>;
}

/** 1초마다 줄어드는 남은 대기 시간 */
function useCountdown(statuses: SourceStatus[] | undefined) {
  const [now, setNow] = useState(() => Date.now());
  const [base, setBase] = useState(() => Date.now());
  useEffect(() => setBase(Date.now()), [statuses]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const elapsed = Math.floor((now - base) / 1000);
  const left = (s: SourceStatus) => Math.max(0, (s.retryAfterSec ?? 0) - elapsed);
  return left;
}

export function RefreshButton({ statuses, refreshing, onClick, disabled }: { statuses?: SourceStatus[]; refreshing: boolean; onClick: () => void; disabled?: boolean }) {
  const left = useCountdown(statuses);
  // 모든 소스가 대기 중일 때만 버튼을 막는다 (일부만 대기 중이면 나머지는 실행됨)
  const minLeft = statuses?.length ? Math.min(...statuses.map(left)) : 0;
  return (
    <Button variant="primary" onClick={onClick} disabled={disabled || refreshing || minLeft > 0} aria-live="polite">
      {refreshing ? (
        <>
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />
          크롤링 중… (최대 2분)
        </>
      ) : minLeft > 0 ? (
        `갱신 (${minLeft}초 후 가능)`
      ) : (
        "⟳ 갱신"
      )}
    </Button>
  );
}

export const statusText: Record<SourceStatus["status"], string> = {
  ok: "성공",
  error: "실패",
  blocked: "차단됨",
  cooldown: "1분 대기",
  skipped: "진행 중",
  never: "아직 검색 안 함",
  waiting: "결과 기다리는 중",
  rejected: "거부됨",
};

export function SourceStatusList({ statuses, refreshed }: { statuses?: SourceStatus[]; refreshed?: SourceStatus[] | null }) {
  const left = useCountdown(statuses);
  if (!statuses) return null;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {statuses.map((s) => {
        const r = refreshed?.find((x) => x.source === s.source);
        const shown = r?.status === "cooldown" ? r : s;
        const bad = shown.status === "error" || shown.status === "blocked" || shown.status === "rejected";
        const wait = left(s);
        return (
          <li key={s.source} className={`rounded-xl border p-3 text-xs ${bad ? "border-red-200 bg-red-50" : "border-slate-200 bg-slate-50"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <SourceBadge source={s.source as keyof typeof tone} />
              <span className={bad ? "font-medium text-red-700" : "text-slate-600"}>
                {statusText[shown.status]}
                {shown.status === "ok" && typeof shown.count === "number" ? ` · ${shown.count}건` : ""}
              </span>
              {wait > 0 && <span className="text-slate-400">다음 갱신 {wait}초 후</span>}
              {s.fetchedAt && <span className="ml-auto text-slate-400">{new Date(s.fetchedAt).toLocaleString("ko-KR")}</span>}
            </div>
            {shown.message && <p className={`mt-1 ${bad ? "text-red-700" : "text-slate-500"}`}>{shown.message}</p>}
            {(bad || (shown.status === "ok" && shown.count === 0)) && shown.manualUrl && (
              <a href={shown.manualUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-brand-600 underline">
                원본 사이트에서 직접 확인 ↗
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
