import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext, Page, Response } from "playwright";
import { log } from "../log";
import { parseJsonOrSse, repairMojibake } from "./util";

const g = globalThis as unknown as { __tripBrowser?: Promise<Browser> };

export class CrawlBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrawlBlockedError";
  }
}

async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright");
  const headful = process.env.CRAWL_HEADFUL === "1";
  const b = await chromium.launch({ headless: !headful });
  b.on("disconnected", () => {
    g.__tripBrowser = undefined;
  });
  return b;
}

export async function getBrowser(): Promise<Browser> {
  if (!g.__tripBrowser) {
    g.__tripBrowser = launch().catch((e) => {
      g.__tripBrowser = undefined;
      throw e;
    });
  }
  return g.__tripBrowser;
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";

/** 크롤링 한 번마다 새 컨텍스트(쿠키 분리)를 만들고 끝나면 닫는다 */
export async function withPage<T>(fn: (page: Page, ctx: BrowserContext) => Promise<T>): Promise<T> {
  const browser = await getBrowser();
  const ctx = await browser.newContext({
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    userAgent: UA,
    viewport: { width: 1366, height: 900 },
    extraHTTPHeaders: { "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8" },
  });
  // 이미지·폰트·미디어는 받지 않아 트래픽과 시간을 줄인다
  await ctx.route("**/*", (route) => {
    const t = route.request().resourceType();
    if (t === "image" || t === "media" || t === "font") return route.abort();
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45_000);
  try {
    return await fn(page, ctx);
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** 조건에 맞는 URL의 JSON(또는 SSE) 응답을 모은다 */
export function collectJson(page: Page, match: (url: string) => boolean) {
  const bodies: unknown[] = [];
  const pending = new Set<Promise<void>>();
  const onResponse = (res: Response) => {
    if (!match(res.url())) return;
    // content-type에 charset이 없는 응답(text/event-stream 등)도 UTF-8로 읽는다
    const p = res
      .body()
      .then((buf) => {
        for (const j of parseJsonOrSse(repairMojibake(buf.toString("utf8")))) bodies.push(j);
      })
      .catch((e) => {
        log.debug("crawl", "응답 본문 읽기 실패", { url: res.url().slice(0, 120), error: String(e).slice(0, 200) });
      })
      .finally(() => pending.delete(p));
    pending.add(p);
  };
  page.on("response", onResponse);
  return {
    bodies,
    /** 진행 중인 응답 본문 읽기를 기다린다 (스트림이 끝나지 않을 수 있어 최대 maxMs) */
    async settle(maxMs = 20_000) {
      await Promise.race([Promise.all([...pending]), sleep(maxMs)]);
    },
    stop() {
      page.off("response", onResponse);
    },
  };
}

/** 페이지 안의 <script type="application/json"> 블록을 모두 파싱 */
export async function embeddedJson(page: Page): Promise<unknown[]> {
  const texts = await page.$$eval('script[type="application/json"], script[data-capla-store-data]', (els) =>
    els.map((e) => e.textContent ?? ""),
  );
  const out: unknown[] = [];
  for (const t of texts) {
    try {
      out.push(JSON.parse(t));
    } catch {
      /* 무시 */
    }
  }
  return out;
}

/** 캡차/차단 페이지 감지 */
export async function detectBlock(page: Page, mainStatus?: number): Promise<string | null> {
  if (mainStatus === 403 || mainStatus === 429) return `HTTP ${mainStatus} 응답 (봇 차단)`;
  const html = (await page.content().catch(() => "")).slice(0, 200_000).toLowerCase();
  const markers = [
    "px-captcha",
    "captcha",
    "are you a robot",
    "access denied",
    "verify you are human",
    "자동입력 방지",
    "비정상적인 접근",
    "unusual traffic",
  ];
  const hit = markers.find((m) => html.includes(m));
  return hit ? `차단 페이지 감지: "${hit}"` : null;
}

/** CRAWL_DEBUG=1이면 원본 JSON을 data/debug에 저장 (파서 수정·fixture 작성용) */
export function dumpDebug(source: string, payload: unknown) {
  if (process.env.CRAWL_DEBUG !== "1") return;
  const dir = path.join(process.cwd(), "data", "debug");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${source}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(payload, null, 1));
  log.info("debug", "원본 응답 저장", { file: path.relative(process.cwd(), file) });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
