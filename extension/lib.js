/*
 * TripPlanner 확장 공용 로직 (순수 함수).
 * background.js보다 먼저 로드되어 전역 TripLib으로 쓰이고, 테스트에서는 require로 불러온다.
 */
(function (root) {
  "use strict";

  const DEFAULT_SERVER = "http://localhost:3000";

  /** 가로챌 검색 결과 API. 사이트 구조가 바뀌면 여기를 고친다 */
  const API_PATTERNS = {
    naver: ["https://flight-api.naver.com/flight/international/searchFlights*"],
    // 스카이스캐너는 내부 API 경로가 자주 바뀌므로 /g/ 아래를 넓게 보고 본문 내용으로 거른다
    skyscanner: ["https://www.skyscanner.co.kr/g/*"],
  };

  /** 검색 결과 본문인지 빠르게 확인하는 표식 */
  const BODY_MARKERS = {
    naver: ["fareMappings"],
    skyscanner: ['"legs"', '"itineraries"'],
  };

  function sourceForApiUrl(url) {
    if (/^https:\/\/flight-api\.naver\.com\/flight\/international\/searchFlights/.test(url)) return "naver";
    if (/^https:\/\/www\.skyscanner\.co\.kr\/g\//.test(url)) return "skyscanner";
    return null;
  }

  function sourceForPageUrl(url) {
    try {
      const h = new URL(url).hostname;
      if (h === "flight.naver.com") return "naver";
      if (h === "www.skyscanner.co.kr") return "skyscanner";
    } catch (e) {
      /* 무시 */
    }
    return null;
  }

  function looksRelevant(source, text) {
    const markers = BODY_MARKERS[source] || [];
    return markers.some((m) => text.indexOf(m) !== -1);
  }

  /** 받은 청크(ArrayBuffer/Uint8Array)를 이어 붙여 UTF-8로 디코딩 */
  function decodeChunks(chunks) {
    let len = 0;
    for (const c of chunks) len += c.byteLength;
    const all = new Uint8Array(len);
    let off = 0;
    for (const c of chunks) {
      all.set(c instanceof Uint8Array ? c : new Uint8Array(c), off);
      off += c.byteLength;
    }
    return new TextDecoder("utf-8").decode(all);
  }

  /** JSON 본문 또는 Server-Sent Events(`data: {...}` 줄들)를 객체 배열로 */
  function parseBody(text) {
    const t = (text || "").trim();
    if (!t) return [];
    try {
      return [JSON.parse(t)];
    } catch (e) {
      /* SSE일 수 있음 */
    }
    const out = [];
    for (const line of t.split(/\r?\n/)) {
      if (line.indexOf("data:") !== 0) continue;
      try {
        out.push(JSON.parse(line.slice(5)));
      } catch (e) {
        /* 무시 */
      }
    }
    return out;
  }

  function normalizeServer(url) {
    const s = String(url || "").trim().replace(/\/+$/, "");
    return /^https?:\/\/[^/]+/.test(s) ? s : DEFAULT_SERVER;
  }

  /**
   * 탭별로 모아 두었다가 마지막 추가 후 delayMs가 지나면 한 번에 보낸다.
   * 스카이스캐너처럼 결과가 여러 응답으로 나눠 오는 경우 요청 수를 줄인다.
   * 모인 크기가 maxBytes를 넘으면 기다리지 않고 바로 보낸다 (네이버 응답은 한 번에 수 MB).
   */
  function createBatcher(delayMs, flush, timers, maxBytes) {
    const limit = maxBytes || 8 * 1024 * 1024;
    // setTimeout을 객체 메서드로 부르면 브라우저에서 this가 Window가 아니라서
    // TypeError가 난다. 반드시 화살표 함수로 감싸 전역 함수로 호출한다.
    const t = timers || { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h) };
    const pending = new Map(); // tabId -> { items, pageUrl, source, timer }
    return {
      add(tabId, source, pageUrl, items, bytes) {
        let p = pending.get(tabId);
        if (!p || p.source !== source || p.pageUrl !== pageUrl) {
          if (p) {
            t.clear(p.timer);
            flush(tabId, p);
          }
          p = { items: [], pageUrl, source, timer: null, bytes: 0 };
          pending.set(tabId, p);
        }
        p.items.push(...items);
        p.bytes += bytes || 0;
        t.clear(p.timer);
        if (p.bytes >= limit) {
          pending.delete(tabId);
          flush(tabId, p);
          return;
        }
        p.timer = t.set(() => {
          pending.delete(tabId);
          flush(tabId, p);
        }, delayMs);
      },
      size: () => pending.size,
    };
  }

  const TripLib = {
    DEFAULT_SERVER,
    API_PATTERNS,
    sourceForApiUrl,
    sourceForPageUrl,
    looksRelevant,
    decodeChunks,
    parseBody,
    normalizeServer,
    createBatcher,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = TripLib;
  else root.TripLib = TripLib;
})(typeof self !== "undefined" ? self : this);
