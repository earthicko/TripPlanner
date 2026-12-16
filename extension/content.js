/* global browser */
"use strict";

/*
 * 네이버 항공권·스카이스캐너 페이지 오른쪽 아래에 전송 결과를 보여 준다.
 * 스카이스캐너가 첫 결과를 HTML 안의 JSON으로 넣어 보내는 경우에 대비해 그 내용도 보낸다.
 */
(function () {
  if (window.__tripplannerContent) return;
  window.__tripplannerContent = true;

  const COLORS = { ok: "#059669", warn: "#b45309", error: "#dc2626", sending: "#2f6fed" };
  let box;

  function ensureBox() {
    if (box && document.body.contains(box)) return box;
    box = document.createElement("div");
    box.setAttribute("role", "status");
    Object.assign(box.style, {
      position: "fixed", right: "16px", bottom: "16px", zIndex: "2147483647", maxWidth: "360px",
      background: "#fff", color: "#0f172a", border: "1px solid #cbd5e1", borderLeft: "4px solid #2f6fed",
      borderRadius: "10px", boxShadow: "0 6px 24px rgba(0,0,0,.18)", padding: "10px 12px",
      font: "13px/1.45 system-ui, 'Malgun Gothic', sans-serif",
    });
    const title = document.createElement("div");
    title.style.fontWeight = "700";
    title.style.marginBottom = "4px";
    title.textContent = "TripPlanner";
    const msg = document.createElement("div");
    msg.className = "tp-msg";
    const actions = document.createElement("div");
    actions.style.marginTop = "6px";
    actions.style.display = "flex";
    actions.style.gap = "8px";
    const resend = document.createElement("button");
    resend.textContent = "다시 보내기";
    const close = document.createElement("button");
    close.textContent = "닫기";
    for (const b of [resend, close]) {
      Object.assign(b.style, { font: "inherit", fontSize: "12px", padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", background: "#f8fafc", cursor: "pointer" });
    }
    resend.addEventListener("click", () => browser.runtime.sendMessage({ type: "tripplanner-resend" }));
    close.addEventListener("click", () => box.remove());
    actions.append(resend, close);
    box.append(title, msg, actions);
    document.body.appendChild(box);
    return box;
  }

  browser.runtime.onMessage.addListener((m) => {
    if (!m || m.type !== "tripplanner-result") return;
    const b = ensureBox();
    b.style.borderLeftColor = COLORS[m.state] || COLORS.sending;
    b.querySelector(".tp-msg").textContent = m.message;
  });

  // 스카이스캐너: HTML에 들어 있는 초기 결과 JSON
  function sendEmbedded() {
    if (location.hostname !== "www.skyscanner.co.kr") return;
    const bodies = [];
    for (const s of document.querySelectorAll('script[type="application/json"]')) {
      const t = s.textContent || "";
      if (t.indexOf('"legs"') === -1) continue;
      try {
        bodies.push(JSON.parse(t));
      } catch (e) {
        /* 무시 */
      }
    }
    if (bodies.length) browser.runtime.sendMessage({ type: "tripplanner-embedded", pageUrl: location.href, bodies });
  }
  sendEmbedded();
})();
