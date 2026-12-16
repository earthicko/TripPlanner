/* global browser, TripLib */
"use strict";

/*
 * 검색 결과 API 응답을 페이지로 그대로 흘려보내면서(filter.write) 사본을 모아
 * 로컬 TripPlanner 앱(/api/import)으로 보낸다. 사이트의 동작은 바꾸지 않는다.
 */

let serverUrl = TripLib.DEFAULT_SERVER;
browser.storage.local.get("serverUrl").then((v) => {
  serverUrl = TripLib.normalizeServer(v.serverUrl);
});
browser.storage.onChanged.addListener((changes) => {
  if (changes.serverUrl) serverUrl = TripLib.normalizeServer(changes.serverUrl.newValue);
});

/** 탭별 마지막 전송 내용 ("다시 보내기"용) */
const lastPayload = new Map();

function notifyTab(tabId, msg) {
  if (tabId < 0) return;
  browser.tabs.sendMessage(tabId, Object.assign({ type: "tripplanner-result" }, msg)).catch(() => {
    /* 탭이 닫혔거나 content script가 아직 없음 */
  });
}

async function send(tabId, payload) {
  lastPayload.set(tabId, payload);
  console.info("[TripPlanner] 전송", payload.source, "응답", payload.bodies.length, "개 →", serverUrl);
  notifyTab(tabId, { state: "sending", message: `TripPlanner로 보내는 중… (응답 ${payload.bodies.length}개)` });
  try {
    const res = await fetch(serverUrl + "/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-TripPlanner-Extension": "1" },
      body: JSON.stringify(payload),
    });
    let body = {};
    try {
      body = await res.json();
    } catch (e) {
      /* 무시 */
    }
    const ok = res.ok && body.ok !== false;
    console.info("[TripPlanner] 서버 응답", res.status, body.message || "");
    const empty = ok && body.count === 0;
    notifyTab(tabId, {
      state: ok ? (empty ? "warn" : "ok") : "error",
      message: body.message || `서버 응답 HTTP ${res.status}`,
    });
  } catch (e) {
    console.warn("[TripPlanner] 서버 연결 실패", serverUrl, e);
    notifyTab(tabId, {
      state: "error",
      message: `TripPlanner 앱(${serverUrl})에 연결할 수 없습니다. 앱이 실행 중인지, 확장 설정의 서버 주소가 맞는지 확인하세요.`,
    });
  }
}

const batcher = TripLib.createBatcher(1500, (tabId, p) => {
  if (p.items.length) send(tabId, { source: p.source, pageUrl: p.pageUrl, bodies: p.items });
});

async function pageUrlFor(details) {
  if (details.tabId >= 0) {
    try {
      const tab = await browser.tabs.get(details.tabId);
      if (tab && tab.url) return tab.url;
    } catch (e) {
      /* 무시 */
    }
  }
  return details.documentUrl || details.originUrl || "";
}

function onBeforeRequest(details) {
  const source = TripLib.sourceForApiUrl(details.url);
  if (!source) return {};
  let filter;
  try {
    filter = browser.webRequest.filterResponseData(details.requestId);
  } catch (e) {
    return {};
  }
  const chunks = [];
  filter.ondata = (event) => {
    chunks.push(event.data);
    filter.write(event.data); // 페이지에는 원본 그대로 전달
  };
  filter.onstop = async () => {
    filter.close();
    try {
      const text = TripLib.decodeChunks(chunks);
      const relevant = TripLib.looksRelevant(source, text);
      console.debug("[TripPlanner] 응답 수신", source, details.url, `${Math.round(text.length / 1024)}KB`, relevant ? "검색 결과" : "무관");
      if (!relevant) return;
      const bodies = TripLib.parseBody(text);
      if (!bodies.length) {
        console.warn("[TripPlanner] 검색 결과로 보이지만 JSON/SSE로 읽지 못함", details.url);
        return;
      }
      const pageUrl = await pageUrlFor(details);
      batcher.add(details.tabId, source, pageUrl, bodies, text.length);
    } catch (e) {
      console.error("[TripPlanner] 응답 처리 실패", details.url, e);
      notifyTab(details.tabId, { state: "error", message: `확장 내부 오류: ${e && e.message ? e.message : e}` });
    }
  };
  filter.onerror = () => {
    try {
      filter.disconnect();
    } catch (e) {
      /* 무시 */
    }
  };
  return {};
}

browser.webRequest.onBeforeRequest.addListener(
  onBeforeRequest,
  { urls: [].concat(TripLib.API_PATTERNS.naver, TripLib.API_PATTERNS.skyscanner), types: ["xmlhttprequest"] },
  ["blocking"],
);

/* content.js에서 오는 메시지: 페이지에 들어 있는 JSON, 다시 보내기 */
browser.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab ? sender.tab.id : -1;
  if (msg && msg.type === "tripplanner-embedded" && Array.isArray(msg.bodies) && msg.bodies.length) {
    const source = TripLib.sourceForPageUrl(msg.pageUrl);
    if (source) batcher.add(tabId, source, msg.pageUrl, msg.bodies);
  } else if (msg && msg.type === "tripplanner-resend") {
    const p = lastPayload.get(tabId);
    if (p) send(tabId, p);
    else notifyTab(tabId, { state: "warn", message: "아직 보낸 데이터가 없습니다. 검색 결과가 나타날 때까지 기다리거나 페이지를 새로 고치세요." });
  }
});

console.info("[TripPlanner] 확장 시작, 서버", serverUrl);
browser.tabs.onRemoved.addListener((tabId) => lastPayload.delete(tabId));
