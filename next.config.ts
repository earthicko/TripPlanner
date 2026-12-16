import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 네이티브 모듈/브라우저 드라이버는 번들링하지 않고 Node에서 직접 로드
  serverExternalPackages: ["better-sqlite3", "playwright", "playwright-core"],
};

export default nextConfig;
