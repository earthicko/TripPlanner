/** 서버 시작 시 한 번 실행: DB를 미리 열고 주요 설정을 로그로 남긴다 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("./lib/log");
  const { getDb } = await import("./lib/db");
  log.info("server", "TripPlanner 시작", {
    logLevel: process.env.LOG_LEVEL ?? "info",
    crawlDebug: process.env.CRAWL_DEBUG === "1",
    node: process.version,
  });
  getDb();
}
