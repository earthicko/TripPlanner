/* global browser, TripLib */
"use strict";

const input = document.getElementById("server");
const status = document.getElementById("status");

browser.storage.local.get("serverUrl").then((v) => {
  input.value = TripLib.normalizeServer(v.serverUrl);
});

document.getElementById("save").addEventListener("click", async () => {
  const url = TripLib.normalizeServer(input.value);
  input.value = url;
  await browser.storage.local.set({ serverUrl: url });
  status.textContent = "저장했습니다.";
});

document.getElementById("test").addEventListener("click", async () => {
  const url = TripLib.normalizeServer(input.value);
  status.textContent = "확인 중…";
  try {
    const r = await fetch(url + "/api/health");
    const j = await r.json();
    status.textContent = j.ok ? `연결됨: ${url}` : `응답이 이상합니다 (HTTP ${r.status})`;
  } catch (e) {
    status.textContent = `연결할 수 없습니다: ${url} — 앱이 실행 중인지 확인하세요.`;
  }
});
