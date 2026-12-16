"use client";

import { useEffect, useState } from "react";
import { SOURCE_LABEL, type FlightSource, type SourceStatus } from "@/lib/types";
import { SourceBadge, statusText } from "./SourcePanel";
import { Button, cx } from "./ui";

/** Firefox 확장의 app-bridge.js가 앱 페이지의 <html>에 다는 표식 */
function useExtensionInstalled() {
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => setInstalled(document.documentElement.dataset.tripplannerExt === "1");
    check();
    // content script가 늦게 실행될 수 있으므로 잠시 뒤 한 번 더, 이후 주기적으로 확인
    const t1 = setTimeout(check, 800);
    const t2 = setInterval(check, 5000);
    return () => {
      clearTimeout(t1);
      clearInterval(t2);
    };
  }, []);
  return installed;
}

const SOURCES: FlightSource[] = ["naver", "skyscanner"];

type Props = {
  planId: string;
  statuses?: SourceStatus[];
  disabled: boolean;
  flush: () => Promise<void>;
  reload: () => Promise<void>;
};

export default function FlightImportPanel({ planId, statuses, disabled, flush, reload }: Props) {
  const installed = useExtensionInstalled();
  const [opening, setOpening] = useState<FlightSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  async function open(source: FlightSource) {
    setError(null);
    // 팝업 차단을 피하려고 클릭 직후 빈 탭을 먼저 연다
    const win = window.open("about:blank", "_blank");
    setOpening(source);
    try {
      await flush(); // 최신 조건을 먼저 저장
      const r = await fetch(`/api/plans/${planId}/import-session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "가져오기를 시작하지 못했습니다.");
      if (win) win.location.href = j.url;
      else window.open(j.url, "_blank");
      await reload();
    } catch (e) {
      win?.close();
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {installed === false && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Firefox 확장 프로그램이 로드되지 않았습니다.</p>
          <p className="mt-1 text-xs">
            항공권은 사이트를 직접 열어 확장 프로그램으로 가져옵니다. 임시 설치는 Firefox를 다시 시작할 때마다 다시 해야 합니다.{" "}
            <button className="underline" onClick={() => setShowHelp((v) => !v)}>
              설치 방법 {showHelp ? "닫기" : "보기"}
            </button>
          </p>
        </div>
      )}
      {showHelp && <InstallHelp />}

      <ul className="grid gap-2 sm:grid-cols-2">
        {SOURCES.map((source) => {
          const s = statuses?.find((x) => x.source === source);
          const bad = s?.status === "rejected";
          return (
            <li key={source} className={cx("flex flex-col gap-2 rounded-xl border p-3 text-xs", bad ? "border-red-200 bg-red-50" : "border-slate-200 bg-slate-50")}>
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge source={source} />
                {s && (
                  <span className={bad ? "font-medium text-red-700" : s.status === "waiting" ? "text-brand-600" : "text-slate-600"}>
                    {s.status === "waiting" && <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-brand-500" aria-hidden />}
                    {statusText[s.status]}
                    {s.status === "ok" && typeof s.count === "number" ? ` · ${s.count}건` : ""}
                  </span>
                )}
                {s?.fetchedAt && <span className="ml-auto text-slate-400">{new Date(s.fetchedAt).toLocaleString("ko-KR")}</span>}
              </div>
              {s?.message && <p className={bad ? "text-red-700" : "text-slate-500"}>{s.message}</p>}
              {s?.status === "waiting" && <p className="text-slate-500">열린 탭에서 검색 결과가 뜨면 자동으로 이 목록에 들어옵니다.</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" disabled={disabled || opening !== null} onClick={() => open(source)}>
                  {opening === source ? "여는 중…" : `${SOURCE_LABEL[source]}에서 열기 ↗`}
                </Button>
                {s?.active && s.expiresAt && <span className="text-slate-400">{new Date(s.expiresAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}까지 받음</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <p className="text-xs text-slate-500">
        버튼을 누르면 앱의 조건(구간·날짜·인원)으로 검색한 사이트가 새 탭에 열립니다. 결과가 나타나면 Firefox 확장 프로그램이 그 데이터를 이 앱으로 보냅니다. 캡차가 나오면 직접 풀어 주세요. 사이트에서 날짜나 인원을 바꾸면 계획과 맞지 않아 저장되지 않습니다.{" "}
        {installed !== false && (
          <button className="underline" onClick={() => setShowHelp((v) => !v)}>
            확장 설치 방법
          </button>
        )}
      </p>
    </div>
  );
}

function InstallHelp() {
  return (
    <ol className="list-decimal space-y-1 rounded-xl border border-slate-200 bg-white p-4 pl-8 text-xs text-slate-700">
      <li>
        Firefox 주소창에 <code className="rounded bg-slate-100 px-1">about:debugging#/runtime/this-firefox</code> 를 입력합니다.
      </li>
      <li>“임시 부가 기능 로드…”를 누릅니다.</li>
      <li>
        <code className="rounded bg-slate-100 px-1">TripPlanner\extension\manifest.json</code> 파일을 고릅니다. WSL 폴더는{" "}
        <code className="rounded bg-slate-100 px-1">\\wsl.localhost\Ubuntu\home\…\TripPlanner\extension</code> 에 있습니다.
      </li>
      <li>이 페이지를 새로 고치면 안내가 사라집니다. Firefox를 다시 시작하면 1~3을 다시 해야 합니다.</li>
    </ol>
  );
}
