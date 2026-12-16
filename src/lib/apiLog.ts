import { log } from "./log";

type Handler<C> = (req: Request, ctx: C) => Promise<Response> | Response;

/**
 * API 라우트 핸들러를 감싸 요청 한 줄 로그(메서드, 경로, 상태, 소요 시간)를 남긴다
 */
export function withLog<C>(handler: Handler<C>, opts?: { quietGet?: boolean }): Handler<C> {
  return async (req, ctx) => {
    const t0 = Date.now();
    const { pathname } = new URL(req.url);
    try {
      const res = await handler(req, ctx);
      // 화면이 주기적으로 다시 불러오는 GET은 성공 시 DEBUG로 낮춰 로그가 넘치지 않게 한다
      const quiet = opts?.quietGet && req.method === "GET" && res.status < 400;
      const level = res.status >= 500 ? "error" : res.status >= 400 ? "warn" : quiet ? "debug" : "info";
      log[level]("http", `${req.method} ${pathname}`, { status: res.status, ms: Date.now() - t0 });
      return res;
    } catch (e) {
      log.error("http", `${req.method} ${pathname}`, { status: 500, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
      return Response.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
    }
  };
}
