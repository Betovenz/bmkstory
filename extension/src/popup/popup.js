const $ = (id) => document.getElementById(id);

function render(s) {
  $("ver").textContent = `v${s.version}`;
  const dot = $("dot");
  if (s.connected) { dot.className = "dot ok"; $("text").textContent = `Bridge เชื่อมต่อแล้ว · พอร์ต ${s.bridgePort}`; }
  else if (s.incompatible) { dot.className = "dot warn"; $("text").textContent = "version ไม่ตรงกับ bridge"; }
  else { dot.className = "dot err"; $("text").textContent = "ยังไม่พบ bridge"; }
  const t = (ms) => (ms ? new Date(ms).toLocaleTimeString("th-TH") : "—");
  $("detail").textContent = `${s.lastError ? s.lastError + " · " : ""}ลองต่อล่าสุด ${t(s.lastAttemptAt)}${s.lastCommandAt ? ` · คำสั่งล่าสุด ${t(s.lastCommandAt)}` : ""}`;
}

function refresh() {
  chrome.runtime.sendMessage({ type: "popup.status" }, (s) => { if (s) render(s); });
}

$("reconnect").addEventListener("click", () => { chrome.runtime.sendMessage({ type: "popup.reconnect" }, () => setTimeout(refresh, 800)); });
$("gemini").addEventListener("click", () => chrome.runtime.sendMessage({ type: "popup.openGemini" }));
refresh();
setInterval(refresh, 2000);
