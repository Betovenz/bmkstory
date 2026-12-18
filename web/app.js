// BMKODE STORY web UI — vanilla SPA, ขับด้วย ui.state จาก bridge (WebSocket /ws/ui)
// ไม่มี state สำคัญใน localStorage; ?mock=1 = ใช้ fixture ใน mock-state.js เพื่อดูหน้าจอ (ไม่ต่อ bridge)
import { MSG } from "/shared/protocol.mjs";
import {
  KINDS, PLATFORMS, IMAGE_STYLES, DEFAULT_IMAGE_STYLE, TONES, VOICES, VIDEO_FAMILIES, VIDEO_MODES, SHOT_SECONDS, PLANNER_QUICK_PROMPTS, LANGUAGES,
  lengthOptions, estimateCredits, dialogueLimits, resolveShotModel, shotSeconds, styleSpec, registerCustomStyles, allImageStyles, customStyleNames, parsePlanFromText, buildBriefPrompt, buildShotPrompts, videoFamily, voiceProfile, shotSpeaker, projectLocations, projectProps, framingOf,
} from "/shared/catalog.mjs";

const $ = (id) => document.getElementById(id);
const MOCK = new URLSearchParams(location.search).get("mock") === "1";

// ---------------------------------------------------------------- state
const S = {
  state: null, connected: false,
  page: "dashboard", projView: "planner", briefStep: 1, settingsTab: "account",
  openPill: null, log: { open: false, tab: "general", filter: "" }, logs: [],
  projectId: null, chatId: null, chatMessages: {}, typing: null, plannerDraft: {}, chatDraft: {},
  selectedShot: null, modal: null, lightbox: null, toast: null, attachments: {}, pending: {}, assemble: {},
  projectList: true, projectFilter: "draft", // หน้าโปรเจกต์เริ่มที่ "เลือกโปรเจกต์" ก่อนเสมอ (ร่างไว้ / กำลังทำ / เสร็จแล้ว / ทั้งหมด)
  brief: null, // ร่าง Brief ที่กำลังกรอก (ผูกกับ projectId เมื่อสร้างแล้ว)
  pendingBriefPrompt: null,
};

// ---------------------------------------------------------------- transport
let ws = null;
let reconnectTimer = null;
function connect() {
  if (MOCK) { S.state = window.BMK_MOCK.state(); S.logs = S.state.logs || []; S.connected = true; render(); return; }
  ws = new WebSocket(`ws://${location.host}/ws/ui`);
  ws.onopen = () => { S.connected = true; send(MSG.UI_HELLO, {}); };
  ws.onclose = () => { S.connected = false; render(); reconnectTimer = setTimeout(connect, 1500); };
  ws.onerror = () => ws.close();
  ws.onmessage = (event) => {
    let msg; try { msg = JSON.parse(event.data); } catch { return; }
    onMessage(msg.type, msg.data || {});
  };
}

function send(type, data = {}) {
  if (MOCK) { window.BMK_MOCK.apply(S, type, data, { render, toast, onMessage }); return; }
  if (!ws || ws.readyState !== WebSocket.OPEN) { toast("ยังไม่ได้เชื่อม bridge", "err"); return; }
  ws.send(JSON.stringify({ v: 1, type, data }));
}

function onMessage(type, data) {
  switch (type) {
    case MSG.UI_STATE: {
      S.state = data;
      registerCustomStyles(data.settings?.customStyles); // สไตล์ที่ผู้ใช้เพิ่มเอง → styleSpec/ตัวเลือกสไตล์รู้จัก
      if (Array.isArray(data.logs) && S.logs.length === 0) S.logs = data.logs;
      if (data.settings?.theme) $("app").dataset.theme = data.settings.theme;
      if (!S.restored) { S.restored = true; restoreUi(data.ui || {}); }
      render();
      break;
    }
    case MSG.LOG: {
      S.logs.push(data);
      if (S.logs.length > 400) S.logs.splice(0, S.logs.length - 400);
      renderLogDock();
      break;
    }
    case MSG.CHAT_MESSAGES: {
      const id = data.conversationId;
      S.chatMessages[id] = data.messages || [];
      const last = S.chatMessages[id].at(-1);
      const p = S.pending[id];
      if (p && last && ((last.role === "assistant" && new Date(last.at) >= new Date(p.startedAt - 1000)) || last.status === "failed")) { delete S.pending[id]; if (S.typing === id) S.typing = null; }
      render();
      break;
    }
    case MSG.CHAT_CHUNK: {
      const list = S.chatMessages[data.conversationId] || [];
      let m = list.find((x) => x.id === data.messageId);
      if (!m) { m = { id: data.messageId, role: "assistant", text: "", at: new Date().toISOString(), streaming: true }; list.push(m); S.chatMessages[data.conversationId] = list; }
      m.text = data.text ?? (m.text + (data.delta || ""));
      S.typing = data.conversationId;
      render();
      break;
    }
    case MSG.CHAT_DONE: { S.typing = null; delete S.pending[data.conversationId]; render(); break; }
    case "project.created": {
      if (S.brief && !S.brief.projectId && !S.pendingPlanProject) { S.brief.projectId = data.projectId; }
      else { S.pendingPlanProject = false; toast("สร้างโปรเจกต์จากแผนแล้ว — ไปต่อที่ตาราง Shot"); S.projectId = data.projectId; S.page = "project"; S.projView = "shots"; S.projectList = false; render(); }
      break;
    }
    case "chat.created": {
      S.chatId = data.conversationId;
      if (data.projectId && S.pendingBriefPrompt) { send("brief.prompt", { projectId: data.projectId }); }
      render();
      break;
    }
    case "brief.prompt": {
      S.plannerDraft[data.projectId] = data.text;
      (S.briefPromptText ||= {})[data.projectId] = data.text; // ข้อความที่ Brief ใส่ให้ — ใช้ตัดสินป้าย "ส่งจาก Brief อัตโนมัติ" (ไม่ใช่ทุกข้อความใน planner)
      S.pendingBriefPrompt = null;
      S.projectId = data.projectId; S.page = "project"; S.projView = "planner"; S.brief = null; S.projectList = false;
      render();
      break;
    }
    case "shot.prompts": { S.modal = { kind: "prompts", data }; render(); break; }
    case "provider.connected": { toast(data.flow?.sessionState === "authenticated" ? `เชื่อมต่อแล้ว · Flow ${data.flow.email || ""}` : `เปิดแท็บแล้ว — ${data.flow?.probeError || "ล็อกอิน Flow ในแท็บที่เปิดให้ แล้วกดเชื่อมต่ออีกครั้ง"}`, data.flow?.sessionState === "authenticated" ? "info" : "err"); break; }
    case MSG.JOB_PROGRESS: { if (S.page === "queue" || S.page === "project" || S.page === "output") render(); break; }
    case "character.saved": { S.modal = null; render(); break; }
    case MSG.ERROR: { toast(data.message || "เกิดข้อผิดพลาด", "err"); break; }
    default: break;
  }
}

// ---------------------------------------------------------------- helpers
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function ic(name, cls = "", size = 18) { return `<span class="ic ${cls}" style="font-size:${size}px">${name}</span>`; }
function toast(text, kind = "info") {
  S.toast = { text, kind };
  renderOverlay();
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { S.toast = null; renderOverlay(); }, 3200);
}
function fmtTime(iso) {
  if (!iso) return "";
  const d = new Date(iso); const now = new Date();
  const same = d.toDateString() === now.toDateString();
  if (same) return d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const diff = Math.round((now - d) / 86400000);
  if (diff === 1) return "เมื่อวาน";
  if (diff < 7) return `${diff} วัน`;
  return d.toLocaleDateString("th-TH", { day: "numeric", month: "short" });
}
function clock(iso) { return iso ? new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""; }
function ago(iso) { if (!iso) return "—"; const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000)); return s < 60 ? `${s} วิที่แล้ว` : `${Math.round(s / 60)} นาทีที่แล้ว`; }
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
function countWords(text) {
  const t = String(text || "").trim(); if (!t) return 0;
  if (!segmenter) return t.split(/\s+/).length;
  let n = 0; for (const s of segmenter.segment(t)) if (s.isWordLike) n += 1; return n;
}
function greeting() { const h = new Date().getHours(); return h < 12 ? "สวัสดีตอนเช้า" : h < 17 ? "สวัสดีตอนบ่าย" : "สวัสดีตอนเย็น"; }
const STATUS_TH = { brief: ["Brief", "edit_note", "var(--gray)"], planning: ["วางแผน", "auto_awesome", "var(--violet)"], storyboard: ["ตาราง Shot", "edit_note", "var(--gray)"], queued: ["ในคิว", "hourglass_empty", "var(--warn)"], generating: ["กำลังเจน", "movie", "var(--info)"], assembling: ["ประกอบ", "movie_edit", "var(--info)"], done: ["เสร็จ", "check_circle", "var(--ok)"], failed: ["ล้มเหลว", "error", "var(--err)"], stopped: ["หยุด", "stop", "var(--gray)"] };
const NEXT_TH = { brief: ["ทำต่อที่ Brief", "brief"], planning: ["ทำต่อที่วางแผน", "planner"], storyboard: ["ทำต่อที่ตาราง Shot", "shots"], queued: ["ดูคิว", "queue"], generating: ["ดูคิว", "queue"], assembling: ["ดูผลงาน", "output"], done: ["ดูผลงาน", "output"], failed: ["ดูคิว", "queue"], stopped: ["ดูคิว", "queue"] };
function kindLabel(id) { return KINDS.find((k) => k.id === id)?.label || id; }
function pageLabel(p) { return ({ dashboard: "Dashboard", brief: "สร้างเรื่อง", chat: "คุยกับ AI", project: "โปรเจกต์", characters: "ตัวละคร", queue: "คิว", output: "ผลงาน", settings: "ตั้งค่า", history: "ประวัติ", post: "โพสต์" })[p] || p; }
function activityIcon(kind) { return ({ "project.create": "add_circle", "project.delete": "delete", "chat.send": "forum", "plan.apply": "map", "queue.submit": "rocket_launch", "queue.run": "play_arrow", "run.done": "check_circle", "run.failed": "error", "run.stopped": "stop", assemble: "movie_edit", "character.sheet": "face", settings: "settings" })[kind] || "history"; }
function project(id = S.projectId) { return S.state?.projects?.find((p) => p.id === id) || null; }
function currentProject() { return project() || S.state?.projects?.[0] || null; }
function lengthText(p) { const sec = (p.shots?.length ? p.shots.reduce((s, x) => s + (Number(x.sec) || 8), 0) : (p.shotCount || 0) * (p.shotSeconds || 8)); return sec >= 120 ? `${Math.round(sec / 60)} นาที` : `${sec} วิ`; }

function gemInfo() {
  const g = S.state?.gemini || {};
  const ext = S.state?.extension || {};
  if (!ext.connected) return { status: "offline", color: "var(--err)", label: "ไม่มี Extension", title: "ไม่มี Extension", sub: "—", tab: "—", fix: "ต้องเชื่อม Extension ก่อน: chrome://extensions → Developer mode → Load unpacked → โฟลเดอร์ extension/ ของโปรเจกต์" };
  if (!g.tabReady) return { status: "offline", color: "var(--err)", label: "ไม่มีแท็บ", title: "ไม่พบแท็บ", sub: g.reason || "—", tab: "ไม่พบ", fix: "ไม่พบแท็บ gemini.google.com — กด \"เปิดแท็บ Gemini ให้\" แล้วล็อกอิน จากนั้น pill จะเขียวเอง (เช็คทุก 30 วิ)" };
  if (!g.signedIn) return { status: "offline", color: "var(--err)", label: "ยังไม่ล็อกอิน", title: "ยังไม่ล็อกอิน", sub: "—", tab: "เปิดอยู่", fix: "แท็บ Gemini เปิดอยู่แต่ยังไม่ล็อกอิน — ล็อกอินในแท็บนั้นแล้วกดรีเฟรชสถานะ" };
  if (g.limited) return { status: "limited", color: "var(--warn)", label: "ชนขีดจำกัด", title: "ชนขีดจำกัด", sub: g.limitResetAt ? `รีเซ็ต ${new Date(g.limitResetAt).toLocaleString("th-TH")}` : "รอรีเซ็ต", tab: "เปิดอยู่", fix: "Gemini แจ้งว่าชนขีดจำกัดการใช้งานบางฟีเจอร์ — ส่งข้อความได้ แต่ถ้าถูกปฏิเสธให้รอรีเซ็ต" };
  return { status: "ok", color: "var(--ok)", label: "พร้อม", title: "พร้อม", sub: g.checkedAt ? `เช็คเมื่อ ${ago(g.checkedAt)}` : "แท็บพร้อม", tab: "เปิดอยู่ · at อ่านได้", fix: "แท็บ Gemini พร้อม ส่งข้อความได้ทันที" };
}
function flowInfo() {
  const f = S.state?.flow || {};
  if (f.sessionState === "authenticated") return { color: f.credits === 0 ? "var(--warn)" : "var(--ok)", label: f.email ? f.email.replace(/(.{2}).+(@.*)/, "$1…$2") : "signed_in", fix: `Flow พร้อมใช้งาน${f.credits != null ? ` · เครดิต ${f.credits}` : " · อ่านเครดิตไม่ได้ (Flow ไม่บอก)"}` };
  if (f.sessionState === "token_rejected") return { color: "var(--err)", label: f.email ? `${f.email.replace(/(.{2}).+(@.*)/, "$1…$2")} ✗` : "ล็อกอินใหม่", fix: f.probeError || `Flow ปฏิเสธบัญชีนี้ — เปิด flow.google.com ในโปรไฟล์ Chrome ที่มี Extension แล้วล็อกอินใหม่ จากนั้นกดรีเฟรชสถานะ` };
  if (f.probeError) return { color: "var(--warn)", label: "session?", fix: `มีแท็บ Flow แต่ตรวจ session ไม่ผ่าน: ${f.probeError}` };
  if (f.sessionState === "tab_ready") return { color: "var(--warn)", label: "แท็บพร้อม", fix: "มีแท็บ Flow ที่ล็อกอินแล้ว — Flow client (milestone 3) จะใช้ session นี้เจนภาพ/วิดีโอ" };
  if (f.sessionState === "needs_login") return { color: "var(--warn)", label: "needs_login", fix: "แท็บ flow.google.com เปิดอยู่แต่ไม่พบ session — ล็อกอินในแท็บนั้น" };
  return { color: "var(--err)", label: f.sessionState || "offline", fix: "ไม่พบแท็บ flow.google.com — ต้องมี Extension เชื่อมต่อก่อน แล้วเปิดแท็บที่ล็อกอินไว้" };
}
function extInfo() {
  const e = S.state?.extension || {};
  if (e.connected && e.compatible) return { color: "var(--ok)", label: `v${e.version}`, fix: "Extension เชื่อมต่อแล้ว" };
  if (e.connected) return { color: "var(--warn)", label: `v${e.version}`, fix: `Extension version ไม่ตรงหรือ capability ขาด: ${(e.missing || []).join(", ") || "—"} — Reload ที่ chrome://extensions` };
  return { color: "var(--err)", label: "offline", fix: e.reason || "ไม่พบ Extension — โหลด unpacked ที่ chrome://extensions แล้วเปิด Developer mode" };
}

// ---------------------------------------------------------------- markdown (เล็ก แต่พอสำหรับคำตอบ Gemini)
function md(src) {
  const lines = String(src || "").replace(/\r/g, "").split("\n");
  const out = []; let i = 0; let list = null;
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1<i>$2</i>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      closeList(); const buf = []; i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i += 1; }
      out.push(`<pre>${esc(buf.join("\n"))}</pre>`); i += 1; continue;
    }
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      closeList();
      const head = line.split("|").filter((c, idx, arr) => idx > 0 && idx < arr.length - 1 || (idx === 0 && c.trim()) || (idx === arr.length - 1 && c.trim())).map((c) => c.trim());
      let rows = []; i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(lines[i].split("|").slice(1, -1).map((c) => c.trim())); i += 1; }
      out.push(`<table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { closeList(); out.push(`<h3>${inline(h[2])}</h3>`); i += 1; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { closeList(); out.push("<hr>"); i += 1; continue; }
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const tag = ul ? "ul" : "ol";
      if (list !== tag) { closeList(); out.push(`<${tag}>`); list = tag; }
      out.push(`<li>${inline((ul || ol)[1])}</li>`); i += 1; continue;
    }
    closeList();
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    i += 1;
  }
  closeList();
  return out.join("");
}

// ---------------------------------------------------------------- render root
let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  // setTimeout ไม่ใช่ requestAnimationFrame — rAF ไม่ยิงเมื่อแท็บอยู่เบื้องหลัง ทำให้ข้อความที่ stream มาไม่ขึ้นจอ
  setTimeout(() => { renderQueued = false; doRender(); }, 0);
}
function doRender() {
  const active = document.activeElement;
  const inMain = active && $("main").contains(active);
  // ช่องพิมพ์แชทต้องไม่บล็อกการวาด (ไม่งั้นข้อความ/คำตอบไม่ขึ้นจนกว่าจะคลิกที่อื่น) — จำค่า+โฟกัส+caret แล้วคืนให้หลังวาด
  const composer = inMain && active.dataset?.composer ? { kind: active.dataset.composer, key: active.dataset.key, value: active.value, start: active.selectionStart, end: active.selectionEnd } : null;
  const editing = inMain && !composer && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
  renderHeader();
  renderNav();
  if (!editing) renderMain(); else S.dirty = true;
  if (composer) {
    const ta = $("main").querySelector(`textarea[data-composer="${composer.kind}"][data-key="${composer.key}"]`);
    if (ta) { ta.value = composer.value; ta.style.height = "auto"; ta.style.height = `${Math.min(120, ta.scrollHeight)}px`; ta.focus({ preventScroll: true }); try { ta.setSelectionRange(composer.start, composer.end); } catch { /* ignore */ } }
  }
  renderLogDock();
  renderOverlay();
}
document.addEventListener("focusout", () => { if (S.dirty) { S.dirty = false; setTimeout(render, 0); } });

function renderHeader() {
  const st = S.state; const ex = extInfo(); const fl = flowInfo(); const gm = gemInfo();
  const theme = $("app").dataset.theme || "dark";
  const pop = (key, title, fix, provider) => S.openPill === key ? `<div class="popover"><h4>${ic(key === "gemini" ? "auto_awesome" : key === "flow" ? "bolt" : "extension", "fill", 22)} ${title}</h4><div class="muted s13">${esc(fix)}</div><div class="row">${provider ? `<button class="btn primary sm" data-act="openTab" data-arg="${provider}">เปิดแท็บ ${provider} ให้</button>` : ""}<button class="btn ghost sm" data-act="connectAll">${ic("sync", "", 16)}เชื่อมต่ออีกครั้ง</button><button class="btn ghost sm" data-act="refreshProviders">${ic("refresh", "", 16)}รีเฟรชสถานะ</button><button class="btn ghost sm" data-act="closePill">ปิด</button></div></div>` : "";
  $("header").innerHTML = `
    <div class="logo"><span class="logo-tile">${ic("movie_filter", "fill", 20).replace('class="ic', 'style="color:var(--grad-fg)" class="ic')}</span><span class="logo-text">BMKODE STORY</span></div>
    <div class="pills">
      <button class="pill" data-act="pill" data-arg="extension">${ic("extension", "fill").replace("<span", `<span style="color:${ex.color}"`)}Extension <span class="sub">${esc(ex.label)}</span></button>
      <button class="pill" data-act="pill" data-arg="flow">${ic("bolt", "fill").replace("<span", `<span style="color:${fl.color}"`)}Flow <span class="num">${st?.flow?.credits ?? "—"}</span><span class="sub">เครดิต</span></button>
      <button class="pill" data-act="pill" data-arg="gemini">${ic("auto_awesome", "fill").replace("<span", `<span style="color:${gm.color}"`)}Gemini <span class="sub">${gm.label}${st?.gemini?.model ? ` · ${esc(st.gemini.model)}` : ""}</span></button>
      ${pop("extension", `Extension · ${ex.label}`, ex.fix, null)}${pop("flow", `Flow · ${fl.label}`, fl.fix, "flow")}${pop("gemini", `Gemini · ${gm.title}`, gm.fix, "gemini")}
    </div>
    <div class="header-right">
      ${!S.connected && !MOCK ? `<span class="err bold s13">${ic("cloud_off", "fill", 16)} bridge หลุด กำลังต่อใหม่…</span>` : ""}
      ${MOCK ? `<span class="badge soft">MOCK</span>` : ""}
      <span class="mono small">v${st?.bridge?.version || "0.1.0"}</span>
      <button class="btn sm" data-act="theme">${ic(theme === "dark" ? "light_mode" : "dark_mode", "fill")}${theme === "dark" ? "Light" : "Dark"}</button>
      <button class="icon-btn" data-act="go" data-arg="settings">${ic("settings", "", 20)}</button>
    </div>`;
}

const NAV_TOP = [["dashboard", "Dashboard", "space_dashboard"], ["brief", "สร้างเรื่อง", "add_circle"], ["chat", "คุยกับ AI", "forum"], ["project", "โปรเจกต์", "folder_open"], ["characters", "ตัวละคร", "face"], ["queue", "คิว", "rocket_launch"], ["output", "ผลงาน", "movie"], ["post", "โพสต์", "share"]];
const NAV_BOTTOM = [["history", "ประวัติ", "history"], ["settings", "ตั้งค่า", "settings"]];
function renderNav() {
  const st = S.state; const done = st?.stats?.doneToday || 0; const goal = st?.settings?.dailyGoal || 20;
  const btn = ([id, label, icon]) => `<button class="${S.page === id ? "active" : ""}" data-act="go" data-arg="${id}">${ic(icon, S.page === id ? "fill" : "", 21)}${label}</button>`;
  $("nav").innerHTML = `${NAV_TOP.map(btn).join("")}<div class="sep"></div>${NAV_BOTTOM.map(btn).join("")}
    <div class="nav-card"><div class="row kanit bold">${ic("local_fire_department", "fill pink", 20)}วันนี้ ${done} คลิป</div><div class="progress"><div style="width:${Math.min(100, Math.round(done / goal * 100))}%"></div></div><div class="hint">เป้า ${goal} คลิป · ใช้ไป ${st?.stats?.creditsUsedToday || 0} เครดิต</div></div>`;
}

function renderMain() {
  if (!S.state) { $("main").innerHTML = `<div class="empty"><span class="tile72 float">${ic("hourglass_empty", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">กำลังเชื่อม bridge…</div><div class="muted">เปิด <span class="mono">npm start</span> แล้วรีเฟรชหน้านี้</div></div>`; return; }
  const pages = { dashboard: pageDashboard, brief: pageBrief, chat: pageChat, project: pageProject, characters: pageCharacters, queue: pageQueue, output: pageOutput, settings: pageSettings, post: pageLater, history: pageHistory };
  $("main").innerHTML = (pages[S.page] || pageDashboard)();
  $("main").scrollTop = S.page === "chat" || S.page === "project" ? 0 : $("main").scrollTop;
  const box = $("main").querySelector(".messages"); if (box) box.scrollTop = box.scrollHeight;
}

// ---------------------------------------------------------------- pages
function pageDashboard() {
  const st = S.state; const gm = gemInfo(); const p0 = currentProject();
  const projects = st.projects.slice(0, 6);
  return `<section class="page">
    <div class="between" style="align-items:flex-end">
      <div><div class="greet">${ic("waving_hand", "fill", 16)}${greeting()}</div><h1 class="h1 big">วันนี้จะเล่าเรื่องอะไรดี?</h1></div>
      <div class="row">${p0 ? `<button class="btn" data-act="openProject" data-arg="${p0.id}">${ic("play_arrow", "", 20)}ทำต่อ "${esc(p0.title)}"</button>` : ""}<button class="btn primary" data-act="newBrief">${ic("add_circle", "fill", 20)}สร้างเรื่องใหม่</button></div>
    </div>
    <div class="grid-4">
      <div class="card stat"><span class="tile grad">${ic("bolt", "fill", 24).replace("<span", '<span style="color:var(--grad-fg)"')}</span><div><div class="label">เครดิต Flow</div><div class="value">${st.flow.credits ?? "—"}</div></div><div class="hint">${st.flow.tier ? `tier ${esc(st.flow.tier)} · ` : ""}${st.flow.checkedAt ? `เช็คเมื่อ ${ago(st.flow.checkedAt)}` : flowInfo().label}</div></div>
      <div class="card stat"><span class="tile" style="--c:var(--info)">${ic("movie", `fill info ${st.stats.generatingShots ? "pulse" : ""}`, 24)}</span><div><div class="label">กำลังเจน</div><div class="value">${st.stats.generatingShots || 0} <small>ช็อต</small></div></div><div class="hint">${st.queue.running ? `${st.queue.lanes} lane` : `${st.queue.items.length} งานในคิว · ${st.queue.lanes} lane`}</div></div>
      <div class="card stat"><span class="tile" style="--c:var(--ok)">${ic("check_circle", "fill ok", 24)}</span><div><div class="label">เสร็จวันนี้</div><div class="value">${st.stats.doneToday || 0} <small>คลิป</small></div></div><div class="hint">ใช้ไป ${st.stats.creditsUsedToday || 0} เครดิต</div></div>
      <div class="card stat"><span class="tile" style="--c:${gm.color}">${ic("auto_awesome", "fill", 24).replace("<span", `<span style="color:${gm.color}"`)}</span><div><div class="label">Gemini</div><div class="value status" style="color:${gm.color}">${gm.title}</div></div><div class="hint">${esc(gm.sub)}</div></div>
    </div>
    ${(st.activity || []).length ? `<div class="card p16"><div class="between"><span class="h3">${ic("history", "fill violet", 20)}ทำต่อจากรอบที่แล้ว <span class="hint">บันทึกการกระทำล่าสุด — คลิกเพื่อไปต่อ</span></span><button class="btn link" data-act="clearActivity">${ic("delete", "", 14)}ล้าง</button></div>
      <div class="col" style="gap:4px">${st.activity.slice(0, 6).map((a) => `<div class="row" style="gap:10px;padding:6px 10px;border-radius:12px;cursor:pointer" data-act="resumeActivity" data-arg="${a.id}" onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background=''"><span class="mono tiny muted" style="width:96px;flex-shrink:0">${fmtTime(a.at)} ${clock(a.at).slice(0, 5)}</span>${ic(activityIcon(a.kind), "", 16)}<span class="s13 ellipsis">${esc(a.text)}</span>${a.page ? `<span class="badge soft tiny ml-auto">${esc(pageLabel(a.page))}</span>` : ""}</div>`).join("")}</div></div>` : ""}
    <div class="col">
      <div class="h2">${ic("folder_open", "violet", 22)}โปรเจกต์ล่าสุด</div>
      ${projects.length ? `<div class="grid-3">${projects.map(projCard).join("")}</div>` : `<div class="empty"><span class="tile72 float">${ic("add_circle", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">ยังไม่มีโปรเจกต์</div><div class="muted">เริ่มจาก "สร้างเรื่องใหม่" หรือคุยกับ AI ให้ช่วยคิดไอเดียก่อน</div><button class="btn" data-act="go" data-arg="chat">ไปคุยกับ AI ${ic("arrow_forward")}</button></div>`}
    </div>
  </section>`;
}
function projCard(p) {
  const [label, icon, color] = STATUS_TH[p.status] || STATUS_TH.brief; const [next] = NEXT_TH[p.status] || NEXT_TH.brief;
  const done = p.shots?.filter((s) => s.status === "done").length || 0;
  const thumb = p.final?.thumbUrl || p.shots?.find((s) => s.image?.url)?.image.url;
  return `<div class="proj-card" data-act="openProject" data-arg="${p.id}">
    <div class="thumbwrap placeholder">${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="">` : "thumbnail"}<span class="kind">${kindLabel(p.kind)}</span><span class="badge solid status" style="--c:${color}">${ic(icon, "fill", 14)}${label}</span></div>
    <div class="body"><div class="title">${esc(p.title)}</div><div class="meta"><span class="row" style="gap:4px">${ic("schedule", "", 15)}${lengthText(p)}</span><span class="row" style="gap:4px">${ic("view_carousel", "", 15)}${done}/${p.shots?.length || p.shotCount || 0}</span>${p.sample ? `<span class="badge soft tiny">ตัวอย่าง</span>` : ""}</div><div class="next">${next} →</div></div></div>`;
}

// ---- Brief
function newBriefDraft() {
  const fam = S.state?.settings?.videoFamily || "veo_free";
  return { projectId: null, title: "", kind: "viral", platform: "tiktok", aspect: "9:16", targetSeconds: 30, lengthChoice: "8", videoFamily: fam, imageStyle: DEFAULT_IMAGE_STYLE, tone: "น่ารัก", language: "th", characters: [], locations: [], world: "", synopsis: "", episodes: 3, minutes: 5 };
}
function briefFromProject(p) { return { projectId: p.id, title: p.title, kind: p.kind, platform: p.platform, aspect: p.aspect, targetSeconds: p.targetSeconds, lengthChoice: p.shotSeconds === 10 ? "10" : "8", videoFamily: p.videoFamily, imageStyle: p.imageStyle || DEFAULT_IMAGE_STYLE, tone: p.tone, language: p.language || "th", characters: p.characters || [], locations: p.locations || [], world: p.world || "", synopsis: p.synopsis || "", episodes: p.episodes || 3, minutes: Math.max(1, Math.round((p.targetSeconds || 300) / 60)) }; }
function briefTarget(b) { return b.kind === "film" ? (Number(b.minutes) || 5) * 60 : b.kind === "series" ? Number(b.targetSeconds) || 90 : Number(b.targetSeconds) || 30; }
function briefChoice(b) { const opts = lengthOptions(briefTarget(b), b.videoFamily); return opts.find((o) => o.id === b.lengthChoice) || opts[0]; }
function briefPayload(b) {
  const c = briefChoice(b);
  return { title: b.title || defaultTitle(b), kind: b.kind, platform: b.platform, aspect: b.aspect, targetSeconds: briefTarget(b), shotSeconds: c.sec, shotCount: c.shots, videoFamily: c.sec === 8 ? b.videoFamily : "omni", imageStyle: b.imageStyle, tone: b.tone, language: b.language || "th", characters: b.characters, locations: b.locations || [], world: b.world, synopsis: b.synopsis, episodes: b.episodes };
}
function defaultTitle(b) { const base = (b.synopsis || "").trim().split(/[\n。.]/)[0].slice(0, 24); return base || `${kindLabel(b.kind)} ใหม่`; }
let briefSaveTimer = null;
function briefSave(immediate = false) {
  const b = S.brief; if (!b) return;
  remember();
  clearTimeout(briefSaveTimer);
  // ยังไม่สร้างโปรเจกต์จนกว่าผู้ใช้จะกรอกอะไรจริง (ชื่อ/ไอเดีย/โลก/ตัวละคร) — กันโปรเจกต์ว่าง "Viral ใหม่" เกลื่อนจากการกดดูขั้นตอนเฉย ๆ
  const meaningful = Boolean((b.title || "").trim() || (b.synopsis || "").trim() || (b.world || "").trim() || (b.characters || []).some((c) => (c.name || "").trim()));
  const run = () => { if (b.projectId) send(MSG.PROJECT_UPDATE, { projectId: b.projectId, ...briefPayload(b) }); else if (meaningful) send(MSG.PROJECT_CREATE, briefPayload(b)); };
  if (immediate) run(); else briefSaveTimer = setTimeout(run, 500);
}
function pageBrief() {
  if (!S.brief) S.brief = newBriefDraft();
  const b = S.brief; const st = S.state; const n = S.briefStep;
  const steps = ["ประเภท", "รูปแบบ", "ตัวละคร + โลก", "ไอเดีย"].map((label, i) => `<div class="step ${n === i + 1 ? "active" : n > i + 1 ? "done" : ""}" data-act="briefStep" data-arg="${i + 1}"><span class="n">${i + 1}</span><span>${label}</span></div>`).join("");
  const est = estimateCredits(Array.from({ length: briefChoice(b).shots }, () => ({ sec: briefChoice(b).sec })), briefChoice(b).sec === 8 ? b.videoFamily : "omni");
  const credits = st.flow.credits; const over = Number.isFinite(credits) && est.total > credits;
  let body = "";
  if (n === 1) body = `<div class="grid-3">${KINDS.map((k) => `<div class="kind-card ${b.kind === k.id ? "active" : ""}" data-act="briefSet" data-key="kind" data-arg="${k.id}">${ic(k.icon, `fill ${k.color}`, 36)}<div class="name">${k.label}</div><div class="muted">${k.desc}</div></div>`).join("")}</div>`;
  if (n === 2) {
    const opts = lengthOptions(briefTarget(b), b.videoFamily); const choice = briefChoice(b);
    body = `<div class="grid-side">
      <div class="card p22" style="gap:18px">
        <div class="form">
          <label>ชื่อเรื่อง</label><input class="input" data-bind="title" value="${esc(b.title)}" placeholder="${esc(defaultTitle(b))}" style="max-width:360px">
          <label>แพลตฟอร์ม</label><div class="seg">${PLATFORMS.map((x) => `<button class="${b.platform === x.id ? "active" : ""}" data-act="briefSet" data-key="platform" data-arg="${x.id}">${ic(x.icon, b.platform === x.id ? "fill" : "")}${x.label}</button>`).join("")}</div>
          <label>สัดส่วน</label><div class="seg"><button class="${b.aspect === "9:16" ? "active" : ""}" data-act="briefSet" data-key="aspect" data-arg="9:16">${ic("stay_current_portrait")}9:16</button><button class="${b.aspect === "16:9" ? "active" : ""}" data-act="briefSet" data-key="aspect" data-arg="16:9">${ic("stay_current_landscape")}16:9</button></div>
          ${b.kind === "film" ? `<label>ความยาว</label><div class="row"><input class="input kanit bold" data-bind="minutes" type="number" min="1" value="${b.minutes}" style="width:96px;font-size:16px"><span class="muted">นาที</span><span class="muted small">≈ ${choice.shots} ช็อต · ไม่จำกัดความยาว</span></div>`
            : b.kind === "series" ? `<label>ตอน × ความยาว</label><div class="row"><input class="input kanit bold" data-bind="episodes" type="number" min="1" value="${b.episodes}" style="width:70px;font-size:16px"><span class="muted">ตอน ×</span><input class="input kanit bold" data-bind="targetSeconds" type="number" min="4" value="${b.targetSeconds}" style="width:96px;font-size:16px"><span class="muted">วินาที/ตอน · ไม่จำกัด</span></div>`
            : `<label>ความยาวที่ต้องการ</label><div class="row"><input class="input kanit bold" data-bind="targetSeconds" type="number" min="4" value="${b.targetSeconds}" style="width:96px;font-size:16px"><span class="muted">วินาที · ใส่ได้ตามต้องการ</span></div>`}
          <label>โมเดลวิดีโอ</label><select class="select" data-bind="videoFamily" style="width:max-content">${VIDEO_FAMILIES.map((f) => `<option value="${f.id}" ${b.videoFamily === f.id ? "selected" : ""} ${f.available === false ? "disabled" : ""}>${f.label} · ${(f.durations || [8]).join("/")} วิ · ${f.credits} เครดิต/ช็อต</option>`).join("")}</select>
          <label>สไตล์ภาพ</label><div class="row wrap">${allImageStyles().map((s) => `<span class="chip ${b.imageStyle === s ? "active" : ""}" data-act="briefSet" data-key="imageStyle" data-arg="${esc(s)}" style="cursor:pointer">${esc(s)}</span>`).join("")}<span class="chip" data-act="openCustomStyle" data-arg="brief" style="cursor:pointer;border-style:dashed" title="เพิ่มสไตล์ของคุณเอง (ลบได้เสมอ)">＋ เพิ่มตัวเลือกอื่น…</span></div>
          <label>ภาษาพูด</label><div class="row wrap">${LANGUAGES.map((l) => `<span class="chip ${(b.language || "th") === l.id ? "active" : ""}" data-act="briefSet" data-key="language" data-arg="${l.id}" style="cursor:pointer">${ic("record_voice_over", "", 14)} ${esc(l.label)}</span>`).join("")}<span class="hint">ย้ำในทุก prompt วิดีโอ — บทพูดต้องเป็นภาษานี้เท่านั้น</span></div>
        </div>
        <div class="col" style="border-top:1px solid var(--border);padding-top:16px">
          <div class="h3">ขอ ${briefTarget(b)} วิ${b.kind === "series" ? "/ตอน" : ""} → เลือกความยาวจริง</div>
          <div class="grid-2" style="gap:10px">${opts.map((o) => `<div class="option ${choice.id === o.id ? "active" : ""}" data-act="briefSet" data-key="lengthChoice" data-arg="${o.id}">${ic(choice.id === o.id ? "check_circle" : "radio_button_unchecked", choice.id === o.id ? "fill violet" : "muted", 28)}<div><div class="t">${o.total} วิ · ${o.shots} × ${o.sec} วิ</div><div class="muted s13">${esc(o.note)}</div></div></div>`).join("")}</div>
        </div>
      </div>
      <div class="grad-border"><div class="inner">
        <div class="h3">${ic("payments", "fill pink", 22)}ประมาณเครดิต</div>
        <div class="between"><span class="muted">ภาพ storyboard ${est.shots} ภาพ</span><span class="ok">ฟรี</span></div>
        <div class="between"><span class="muted">วิดีโอ ${est.shots} × ${resolveShotModel(choice.sec === 8 ? b.videoFamily : "omni", choice.sec).credits}</span><span>${est.videos}</span></div>
        ${b.kind === "series" ? `<div class="between"><span class="muted">× ${b.episodes} ตอน</span><span>${est.total * (Number(b.episodes) || 1)}</span></div>` : ""}
        <div class="between" style="align-items:baseline;border-top:1px solid var(--border);padding-top:10px"><span class="bold">รวม</span><span class="kanit" style="font-size:28px;font-weight:700">${est.free ? `<span class="ok">ฟรี</span>` : `${b.kind === "series" ? est.total * (Number(b.episodes) || 1) : est.total} <span class="s13 muted" style="font-weight:400">เครดิต</span>`}</span></div>
        <div class="small bold muted">${est.free ? "โมเดลฟรี — ไม่หักเครดิต" : Number.isFinite(credits) ? (over ? `มี ${credits} เครดิต ต้องใช้ ~${est.total} (Flow จะปฏิเสธถ้าไม่พอ)` : `เหลือหลังเจน ~${credits - est.total} เครดิต`) : "ยังไม่ทราบเครดิต"}</div>
      </div></div>
    </div>`;
  }
  if (n === 3) {
    body = `<div class="grid-2">
      <div class="card" style="gap:12px">
        <div class="between"><span class="h3">${ic("face", "fill cyan", 22)}ตัวละคร</span><button class="btn ghost sm" data-act="pickCharacter">${ic("photo_library")}เลือกจากคลัง</button></div>
        ${b.characters.map((c, i) => `<div class="char-edit">
          <div class="sheet placeholder">${c.sheetUrl ? `<img class="thumb" src="${esc(c.sheetUrl)}" alt="">` : "3:4"}</div>
          <div class="col" style="gap:8px">
            <input class="input bold" data-bind="characters.${i}.name" value="${esc(c.name)}" placeholder="ชื่อตัวละคร">
            <textarea class="textarea s13" rows="2" data-bind="characters.${i}.look" placeholder="ลักษณะ หน้าตา เสื้อผ้า นิสัย">${esc(c.look || "")}</textarea>
            <input class="input s13" data-bind="characters.${i}.size" value="${esc(c.size || "")}" placeholder="ขนาดจริง (อังกฤษ) เช่น 35 cm tall cat, as tall as the robot vacuum is wide" title="ขนาดจริงเทียบกับตัวละครอื่น/ของในฉาก — ใช้ล็อกไม่ให้ตัวละครย่อ/ขยายในแต่ละช็อต">
            <input class="input s13" data-bind="characters.${i}.palette" value="${esc(c.palette || "")}" placeholder="สีเจาะจงทุกส่วน + hex เช่น body: matte pure white #F4F4F4; bumper: charcoal #2B2B2B" title="1 ส่วน = 1 สี พร้อมรหัส hex — ใช้ล็อกสีไม่ให้เปลี่ยนในแต่ละช็อต">
            <div class="row wrap"><select class="select pill" data-bind="characters.${i}.voice">${VOICES.map((v) => `<option ${c.voice === v ? "selected" : ""}>${v}</option>`).join("")}</select><button class="btn primary xs" data-act="genSheet" data-arg="${i}">${ic("auto_fix_high", "fill", 16)}เจน sheet</button><button class="btn ghost xs" data-act="uploadSheet" data-arg="${i}">${ic("upload", "", 16)}อัปโหลด</button><button class="btn danger xs" data-act="removeBriefChar" data-arg="${i}">${ic("delete", "", 16)}</button></div>
          </div></div>`).join("")}
        <button class="dashed-btn" data-act="addBriefChar">${ic("person_add", "", 20)}เพิ่มตัวละคร</button>
      </div>
      <div class="card" style="gap:12px"><div class="between"><span class="h3">${ic("public", "fill warn", 22)}ฉากหลัก / โลก</span><button class="btn ghost sm" data-act="pickLocation">${ic("photo_library")}เลือกฉากจากคลัง</button></div>
        ${(b.locations || []).map((l, i) => `<div class="row" style="gap:10px"><span class="placeholder" style="width:64px;height:44px;border-radius:8px;overflow:hidden">${l.url ? `<img class="thumb" src="${esc(l.url)}" alt="">` : "scene"}</span><div><div class="bold">${esc(l.name)}</div><div class="tiny muted">${esc(l.projectTitle || l.sourceLocationName || "ฉากที่เลือก")}</div></div><button class="btn danger xs ml-auto" data-act="removeBriefLocation" data-arg="${i}">${ic("delete", "", 15)}</button></div>`).join("")}
        <textarea class="textarea" rows="8" data-bind="world" placeholder="บรรยากาศ สถานที่ ยุคสมัย แสง สี (ถ้าไม่เลือกจากคลัง Gemini จะเสนอฉากใหม่)">${esc(b.world)}</textarea><div class="hint">เลือกฉากเดิมเพื่อใช้ภาพอ้างอิงเดิม หรือเว้นไว้เพื่อให้ระบบสร้างฉากใหม่ภายหลัง</div></div>
    </div>`;
  }
  if (n === 4) {
    const c = briefChoice(b); const chars = b.characters.length;
    body = `<div class="grid-side">
      <div class="card" style="gap:12px">
        <span class="h3">${ic("lightbulb", "fill pink", 22)}เรื่องย่อ</span>
        <textarea class="textarea" rows="6" data-bind="synopsis" placeholder="เล่าสั้น ๆ ว่าเรื่องนี้เกี่ยวกับอะไร ใครทำอะไร จบยังไง">${esc(b.synopsis)}</textarea>
        <div class="row wrap"><span class="muted bold">โทน</span>${TONES.map((t) => `<span class="chip ${b.tone === t ? "active" : ""}" data-act="briefSet" data-key="tone" data-arg="${esc(t)}" style="cursor:pointer">${esc(t)}</span>`).join("")}</div>
        <div class="dropzone" data-act="dropRef">${ic("add_photo_alternate", "", 30)}ลาก-วางภาพอ้างอิง (jpg / png / webp) — แนบไปกับข้อความแรกที่ส่ง Gemini</div>
      </div>
      <div class="grad-border"><div class="inner">
        <div class="h3">พร้อมส่งให้ Gemini</div>
        <div class="muted s13">${kindLabel(b.kind)} · ${PLATFORMS.find((x) => x.id === b.platform)?.label} ${b.aspect} · ${c.total} วิ (${c.shots}×${c.sec}) · ${c.label} · ${esc(b.imageStyle)} · ตัวละคร ${chars}</div>
        <div class="between bold"><span>ประมาณ</span><span>~${est.total} เครดิต</span></div>
        <button class="btn primary block" data-act="briefPlan">${ic("auto_awesome", "fill", 20)}วางแผนด้วย Gemini</button>
        <div class="hint">จะเปิดห้องแชทของโปรเจกต์นี้ และเตรียมข้อความแรกให้แก้ก่อนส่ง</div>
      </div></div>
    </div>`;
  }
  return `<section class="page narrow">
    <div><h1 class="h1">${b.projectId ? "แก้ Brief" : "สร้างเรื่องใหม่"}</h1><div class="muted">บันทึกร่างอัตโนมัติ · ครบ 4 ขั้นแล้วส่งให้ Gemini</div></div>
    <div class="stepper">${steps}</div>
    ${body}
    <div class="between"><button class="btn ghost" data-act="briefPrev" ${n === 1 ? "disabled" : ""}>${ic("arrow_back", "", 20)}ย้อนกลับ</button><button class="btn primary" data-act="briefNext">${n === 4 ? "วางแผนด้วย Gemini" : "ถัดไป"}${ic("arrow_forward", "", 20)}</button></div>
  </section>`;
}

// ---- Chat (component ใช้ร่วมกับ Planner)
function chatRooms() {
  const rooms = S.state.chats || [];
  const q = (S.roomFilter || "").trim();
  const filt = (r) => !q || r.title.includes(q) || (r.lastMessage || "").includes(q);
  const free = rooms.filter((r) => !r.projectId && filt(r));
  const proj = rooms.filter((r) => r.projectId && filt(r));
  const room = (r) => `<div class="room ${S.chatId === r.conversationId ? "active" : ""}" data-act="openChat" data-arg="${r.conversationId}"><span class="tile34">${ic(r.icon || "forum", "fill")}</span><div class="grow"><div class="between" style="gap:8px"><span class="title ellipsis">${esc(r.title)}</span><span class="tiny muted row" style="flex-shrink:0;gap:3px">${r.geminiCid ? ic("auto_awesome", "fill violet", 12) : ""}${fmtTime(r.lastMessageAt)}</span></div><div class="small muted ellipsis">${esc(r.lastMessage || "ยังไม่มีข้อความ")}</div></div></div>`;
  return `<aside class="rooms">
    <button class="btn primary block" data-act="newChat">${ic("add", "", 20)}ห้องใหม่</button>
    <div class="search bg">${ic("search", "muted")}<input data-bind-local="roomFilter" placeholder="ค้นหาห้อง…" value="${esc(S.roomFilter || "")}" style="font-size:13px"></div>
    <div class="list">${free.map(room).join("") || `<div class="hint" style="padding:8px 12px">ยังไม่มีห้อง — กด "ห้องใหม่"</div>`}
      ${proj.length ? `<div class="group">${ic("folder", "", 16)}ห้องของโปรเจกต์</div>${proj.map((r) => room({ ...r, title: project(r.projectId)?.title || r.title })).join("")}` : ""}
    </div></aside>`;
}
function chatMain({ planner = false, projectId = null } = {}) {
  const id = S.chatId; const meta = (S.state.chats || []).find((c) => c.conversationId === id);
  const msgs = id ? S.chatMessages[id] : null;
  if (id && msgs === undefined) { S.chatMessages[id] = []; send(MSG.CHAT_OPEN, { conversationId: id }); }
  const gm = gemInfo(); const blocked = gm.status === "offline";
  const draftKey = planner ? projectId : id;
  const draft = planner ? (S.plannerDraft[draftKey] || "") : (S.chatDraft[draftKey] || "");
  const quick = planner ? PLANNER_QUICK_PROMPTS : (S.state.quickPrompts || []);
  const head = planner
    ? `<div class="chat-head">${ic("auto_awesome", "fill violet", 20)}<span class="title" style="font-size:16px">แชท Gemini</span>${meta ? geminiTag(meta) : ""}<div class="ml-auto row" style="gap:6px"><button class="btn ghost xs" data-act="newChat" data-arg="${projectId}">${ic("add", "", 16)}ห้องใหม่</button><select class="select pill" data-bind-local="chatId" style="font-size:12px"><option value="">เลือกห้อง (${(project(projectId)?.conversationIds || []).length})</option>${(project(projectId)?.conversationIds || []).map((cid) => `<option value="${cid}" ${cid === id ? "selected" : ""}>${esc((S.state.chats.find((c) => c.conversationId === cid) || {}).title || cid)}</option>`).join("")}</select></div></div>`
    : `<div class="chat-head">${meta ? `<span class="title">${esc(meta.title)}</span>${geminiTag(meta)}<div class="ml-auto row" style="gap:6px"><button class="btn ghost xs" data-act="renameChat">${ic("edit", "", 16)}เปลี่ยนชื่อ</button><button class="btn danger xs" data-act="deleteChat">${ic("delete", "", 16)}ลบ</button></div>` : `<span class="title muted">เลือกห้อง หรือสร้างห้องใหม่</span>`}</div>`;
  const body = !id ? `<div class="messages"><div class="empty" style="margin:auto;border:0"><span class="tile72 float">${ic("forum", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">คุยกับ Gemini ได้เลย</div><div class="muted" style="max-width:420px">คิดไอเดีย เขียนบท หรือให้สรุปเป็น JSON แผนเรื่อง — พอได้แผนที่ชอบ กด "สร้างเรื่องจากแผนนี้" ได้ทันที</div><button class="btn primary" data-act="newChat" data-arg="${projectId || ""}">${ic("add", "", 20)}ห้องใหม่</button></div></div>`
    : `<div class="messages">${(msgs || []).map((m) => renderMessage(m, id, projectId)).join("")}${waitingBubble(id, msgs)}</div>`;
  const composer = `<div class="composer-wrap">
    ${blocked ? `<div class="blocked-bar" style="--c:${gm.color}">${ic("warning", "fill", 20)}${esc(gm.fix)}<button class="btn ghost xs ml-auto" data-act="openTab" data-arg="gemini">เปิดแท็บ Gemini</button></div>` : ""}
    ${planner && draft ? `<div class="hint row">${ic("bolt", "pink", 14)}ข้อความแรกประกอบจาก Brief อัตโนมัติ · แก้ก่อนส่งได้</div>` : ""}
    ${!planner ? `<div class="quick">${ic("bolt", "fill pink", 16)}${quick.map((q) => `<button class="chip s2" data-act="quickPrompt" data-arg="${q.id}" title="${esc(q.text)}">${esc(q.label)}</button>`).join("")}<button class="chip dashed" data-act="saveQuick">${ic("star", "", 15)}บันทึกเป็นปุ่มลัด</button></div>` : ""}
    ${(S.attachments[draftKey] || []).length ? `<div class="row wrap">${S.attachments[draftKey].map((a, i) => `<span class="chip tag">${ic("image", "cyan", 14)}${esc(a.name)} <button class="btn link" data-act="removeAttachment" data-arg="${i}" title="เอาออก">${ic("close", "", 14)}</button></span>`).join("")}</div>` : ""}
    <div class="composer"><button class="btn round36" data-act="attach" title="แนบรูป (jpg/png/webp)">${ic("attach_file", "", 22)}</button><textarea rows="1" data-composer="${planner ? "planner" : "chat"}" data-key="${draftKey || ""}" placeholder="${blocked ? `ปิดอยู่ — ${gm.title}` : "พิมพ์ข้อความ… (Shift+Enter ขึ้นบรรทัดใหม่)"}" ${blocked || !id ? "disabled" : ""}>${esc(draft)}</textarea><button class="btn primary round" data-act="sendChat" ${blocked || !id ? "disabled" : ""}>${ic("send", "fill", 20)}</button></div>
    ${planner ? `<div class="quick">${ic("bolt", "fill pink", 16)}${quick.map((q) => `<button class="chip s2" data-act="quickPrompt" data-arg="${q.id}" title="${esc(q.text)}">${esc(q.label)}</button>`).join("")}</div>` : ""}
  </div>`;
  return `<div class="chat-main">${head}${body}${composer}</div>`;
}
// ป้ายห้อง Gemini ที่ผูกอยู่: มี cid จริง = ลิงก์เปิดห้องนั้นใน gemini.google.com; ยังไม่มี = จะสร้างเมื่อส่งข้อความแรก
function geminiTag(meta) {
  if (meta.geminiCid) return `<a class="mono-id" href="https://gemini.google.com/app/${esc(meta.geminiCid.replace(/^c_/, ""))}" target="_blank" rel="noopener" title="เปิดห้องนี้ใน Gemini" style="text-decoration:none">${ic("auto_awesome", "fill violet", 13)} ${esc(meta.geminiCid)} ${ic("open_in_new", "", 12)}</a>`;
  return `<span class="mono-id" title="ยังไม่ได้ผูกห้อง Gemini — จะสร้างห้องใหม่ใน Gemini เมื่อส่งข้อความแรก">${ic("auto_awesome", "", 13)} ยังไม่ผูก Gemini</span>`;
}
// บับเบิล "กำลังตอบ…" ของ Gemini — แสดงตั้งแต่กดส่งจนกว่า chunk แรกจะมา (แล้ว streaming bubble แทน) หรือจนตอบเสร็จ
function waitingBubble(id, msgs) {
  const p = S.pending[id];
  if (!p) return "";
  if ((msgs || []).some((m) => m.streaming)) return "";
  return `<div class="msg-ai waiting" data-pending="${id}"><span class="avatar">${ic("auto_awesome", "fill violet pulse")}</span><div class="body"><div class="bubble"><div class="row"><span class="dots"><span></span><span></span><span></span></span><span class="phase">${pendingPhase(p)}</span></div><div class="hint">Gemini กำลังทำงานในแท็บจริง · <span class="elapsed">${Math.round((Date.now() - p.startedAt) / 1000)}</span> วิ</div></div><button class="btn danger xs" data-act="stopChat" style="align-self:flex-start">${ic("stop_circle", "fill", 15)}หยุด</button></div></div>`;
}
function pendingPhase(p) {
  const s = (Date.now() - p.startedAt) / 1000;
  return s < 2 ? "กำลังส่งให้ Gemini…" : s < 6 ? "Gemini กำลังอ่านคำถาม…" : s < 15 ? "กำลังคิดคำตอบ…" : s < 40 ? "กำลังเรียบเรียงคำตอบ…" : "ยังคิดอยู่ (คำตอบยาวหรือโมเดล Pro ใช้เวลานาน)…";
}
setInterval(() => {
  for (const el of document.querySelectorAll("[data-pending]")) { const p = S.pending[el.dataset.pending]; if (!p) continue; el.querySelector(".phase").textContent = pendingPhase(p); el.querySelector(".elapsed").textContent = Math.round((Date.now() - p.startedAt) / 1000); }
}, 1000);
function renderMessage(m, chatId, projectId) {
  if (m.role === "user") {
    return `<div class="msg-user"><div class="col" style="align-items:flex-end;max-width:70%;gap:0"><div class="bubble ${m.local ? "local" : ""}" style="max-width:none">${m.fromBrief ? `<div class="from-brief">${ic("bolt", "", 14)}ส่งจาก Brief อัตโนมัติ · แก้ก่อนส่งได้</div>` : ""}${(m.attachments || []).map((a) => `<div class="att">${a.url || a.dataUrl ? `<img class="thumb" src="${esc(a.url || a.dataUrl)}" alt="">` : `<div class="placeholder mono" style="height:100%;font-size:10px">${esc(a.name || "file")}</div>`}</div>`).join("")}${esc(m.text)}</div>${m.local ? `<div class="tiny muted" style="text-align:right;margin-top:2px">${ic("schedule", "", 12)} กำลังส่ง…</div>` : ""}${m.status === "failed" ? `<div class="failed">${ic("error", "fill", 14)}${esc(m.error || "ส่งไม่สำเร็จ")}</div><div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn xs s2" data-act="retryMsg" data-arg="${m.id}">${ic("replay", "", 15)}ส่งซ้ำ</button></div>` : ""}</div></div>`;
  }
  const parsed = parsePlanFromText(m.text);
  const html = md(m.text) + (parsed.ok ? `<div class="schema-badge">${ic("verified", "fill", 15)}schema</div>` : "");
  const planCard = parsed.ok ? `<div class="plan-card">${ic("celebration", "fill ok float", 28)}<div><div class="t">ตรวจพบแผนเรื่อง!</div><div class="s13 muted">${parsed.plan.shots.length} ช็อต · ${parsed.plan.shots.reduce((s, x) => s + x.sec, 0)} วิ · ตัวละคร ${parsed.plan.characters.length || "-"} · JSON ผ่าน schema</div></div>${projectId ? `<button class="btn ok sm ml-auto" data-act="applyPlan" data-arg="${m.id}">ใช้แผนนี้${ic("arrow_forward")}</button>` : `<button class="btn ok sm ml-auto" data-act="projectFromPlan" data-arg="${m.id}">สร้างเรื่องจากแผนนี้${ic("arrow_forward")}</button>`}</div>` : "";
  return `<div class="msg-ai"><span class="avatar">${ic("auto_awesome", "fill violet")}</span><div class="body"><div class="bubble md ${m.streaming ? "streaming" : ""}">${html}${m.streaming ? `<span class="caret"></span>` : ""}</div>${m.streaming ? `<div class="row tiny muted">${ic("auto_awesome", "fill violet pulse", 12)} กำลังพิมพ์คำตอบ… <button class="btn danger xs" data-act="stopChat">${ic("stop_circle", "fill", 14)}หยุด</button></div>` : ""}${planCard}<button class="btn link" data-act="copyMsg" data-arg="${m.id}">${ic("content_copy", "", 15)}คัดลอก</button></div></div>`;
}
function pageChat() {
  if (!S.chatId) { const first = (S.state.chats || []).find((c) => !c.projectId) || S.state.chats?.[0]; if (first) S.chatId = first.conversationId; }
  return `<section class="chat-box">${chatRooms()}${chatMain()}</section>`;
}

// ---- Project (Planner / Shots)
const PROJECT_GROUPS = {
  draft: { label: "ที่ร่างไว้", icon: "edit_note", test: (p) => ["brief", "planning", "storyboard"].includes(p.status) },
  active: { label: "กำลังทำ", icon: "rocket_launch", test: (p) => ["queued", "generating", "assembling", "failed", "stopped"].includes(p.status) },
  done: { label: "เสร็จแล้ว", icon: "check_circle", test: (p) => p.status === "done" },
  all: { label: "ทั้งหมด", icon: "folder_open", test: () => true },
};
function projectListView() {
  const all = [...S.state.projects].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const filter = PROJECT_GROUPS[S.projectFilter] ? S.projectFilter : "draft";
  let list = all.filter(PROJECT_GROUPS[filter].test);
  if (!list.length && filter === "draft" && all.length) list = all; // ไม่มีร่าง → โชว์ทั้งหมดแทนหน้าว่าง
  const counts = Object.fromEntries(Object.entries(PROJECT_GROUPS).map(([k, g]) => [k, all.filter(g.test).length]));
  const card = (p) => {
    const [label, icon, color] = STATUS_TH[p.status] || STATUS_TH.brief; const [next] = NEXT_TH[p.status] || NEXT_TH.brief;
    const done = p.shots.filter((s) => s.status === "done").length;
    const thumb = p.final?.thumbUrl || p.shots.find((s) => s.image?.url)?.image.url || (p.characters || []).map((c) => c.sheetUrl || S.state.characters.find((x) => x.id === c.characterId)?.sheetUrl).find(Boolean);
    return `<div class="proj-card" data-act="openProject" data-arg="${p.id}">
      <div class="thumbwrap placeholder" style="aspect-ratio:16/10;max-height:160px">${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="">` : "ยังไม่มีภาพ"}<span class="kind">${kindLabel(p.kind)}</span><span class="badge solid status" style="--c:${color}">${ic(icon, "fill", 14)}${label}</span></div>
      <div class="body"><div class="title">${esc(p.title)}</div>
        <div class="meta"><span class="row" style="gap:4px">${ic("calendar_today", "", 14)}สร้าง ${fmtTime(p.createdAt)}</span><span class="row" style="gap:4px">${ic("view_carousel", "", 15)}${done}/${p.shots.length || p.shotCount || 0} ช็อต · ${lengthText(p)}</span></div>
        <div class="meta"><span class="mono">#${p.orderNo}</span><span>${(p.characters || []).map((c) => c.name).filter(Boolean).slice(0, 3).join(", ") || "ยังไม่มีตัวละคร"}</span>${p.sample ? `<span class="badge soft tiny">ตัวอย่าง</span>` : ""}</div>
        <div class="between" style="margin-top:6px"><span class="next">${next} →</span><button class="btn link err" data-act="deleteProject" data-arg="${p.id}" title="ลบ">${ic("delete", "", 15)}</button></div></div></div>`;
  };
  return `<section class="page">
    <div class="between" style="align-items:flex-end"><div><h1 class="h1">โปรเจกต์</h1><div class="muted">เลือกโปรเจกต์ที่จะทำต่อ — เรียงตามวันที่สร้าง ใหม่สุดก่อน</div></div><button class="btn primary" data-act="newBrief">${ic("add_circle", "fill", 20)}สร้างเรื่องใหม่</button></div>
    <div class="seg boxed" style="width:max-content">${Object.entries(PROJECT_GROUPS).map(([k, g]) => `<button class="${filter === k ? "active" : ""}" data-act="projectFilter" data-arg="${k}">${ic(g.icon, filter === k ? "fill" : "", 17)}${g.label} <span class="badge ${filter === k ? "" : "soft"} tiny" style="${filter === k ? "background:oklch(0 0 0 / .2);color:inherit" : ""}">${counts[k]}</span></button>`).join("")}</div>
    ${list.length ? `<div class="gallery" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${list.map(card).join("")}</div>` : `<div class="empty"><span class="tile72 float">${ic(PROJECT_GROUPS[filter].icon, "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">ไม่มีโปรเจกต์${PROJECT_GROUPS[filter].label}</div><div class="muted">${all.length ? "ลองเลือกกลุ่มอื่นด้านบน" : "เริ่มจาก \"สร้างเรื่องใหม่\" หรือคุยกับ AI ให้ช่วยคิดไอเดียก่อน"}</div>${all.length ? "" : `<button class="btn" data-act="go" data-arg="chat">ไปคุยกับ AI ${ic("arrow_forward")}</button>`}</div>`}
  </section>`;
}

function pageProject() {
  if (S.projectList || !project(S.projectId)) return projectListView();
  const p = project(S.projectId);
  if (!p) return projectListView();
  if (!project(S.projectId)) S.projectId = p.id; // อย่าทับ id ที่เพิ่งสร้างซึ่ง state ยังมาไม่ถึง
  const steps = [["brief", "Brief", "edit_note"], ["planner", "วางแผน", "auto_awesome"], ["shots", "ตาราง Shot", "view_carousel"], ["queue", "คิว", "rocket_launch"], ["output", "ผลงาน", "movie"]];
  const thumb = p.final?.thumbUrl || p.shots?.find((s) => s.image?.url)?.image.url;
  const others = S.state.projects.length > 1 ? `<select class="select pill" data-bind-local="projectId">${S.state.projects.map((x) => `<option value="${x.id}" ${x.id === p.id ? "selected" : ""}>${esc(x.title)}</option>`).join("")}</select>` : "";
  return `<section class="page gap16" style="max-width:none">
    <div class="proj-head"><button class="icon-btn" data-act="closeProject" title="กลับไปเลือกโปรเจกต์">${ic("arrow_back", "", 20)}</button><span class="thumb52 placeholder">${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="">` : ""}</span><div><h1>${esc(p.title)}</h1><div class="muted s13 row" style="gap:10px"><span>${kindLabel(p.kind)}</span><span>${PLATFORMS.find((x) => x.id === p.platform)?.label || ""} ${p.aspect}</span><span class="mono">#${p.orderNo}</span>${p.sample ? `<span class="badge soft tiny">ตัวอย่าง</span>` : ""}</div></div>
      <div class="ml-auto row"><button class="icon-btn" data-act="connectAll" title="เชื่อมต่ออีกครั้ง: เปิด labs.google/fx · flow.google.com · gemini.google.com/app แล้วตรวจสถานะใหม่">${ic("sync", "", 18)}</button>${others}<div class="seg boxed">${steps.map(([id, label, icon]) => `<button class="${S.projView === id && S.page === "project" ? "active" : ""}" data-act="projView" data-arg="${id}">${ic(icon, "", 17)}${label}</button>`).join("")}</div><button class="btn danger xs" data-act="deleteProject" data-arg="${p.id}" title="ลบโปรเจกต์">${ic("delete", "", 16)}</button></div></div>
    ${S.projView === "shots" ? shotsView(p) : plannerView(p)}
  </section>`;
}
function plannerView(p) {
  if (!S.chatId || !(p.conversationIds || []).includes(S.chatId)) S.chatId = (p.conversationIds || []).at(-1) || null;
  if (!S.chatId && !S.plannerDraft[p.id]) S.plannerDraft[p.id] = buildBriefPrompt(p);
  const plan = p.plan; const shots = p.shots || [];
  const total = shots.reduce((s, x) => s + (Number(x.sec) || 8), 0);
  const chars = new Set(shots.flatMap((s) => s.characters || [])).size || (p.characters || []).length;
  const icons = ["phishing", "explore", "flare", "movie", "celebration"]; const colors = ["pink", "cyan", "warn", "info", "ok"];
  return `<div class="planner">
    <div class="chat-box planner">${S.chatId ? chatMain({ planner: true, projectId: p.id }) : `<div class="chat-main"><div class="chat-head">${ic("auto_awesome", "fill violet", 20)}<span class="title" style="font-size:16px">แชท Gemini</span></div><div class="messages"><div class="empty" style="margin:auto;border:0"><span class="tile72 float">${ic("auto_awesome", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">ยังไม่มีห้องของโปรเจกต์นี้</div><div class="muted" style="max-width:420px">เปิดห้องใหม่ แล้วข้อความแรกจะถูกประกอบจาก Brief ให้อัตโนมัติ</div><button class="btn primary" data-act="newChat" data-arg="${p.id}">${ic("add", "", 20)}ห้องใหม่</button></div></div></div>`}</div>
    <aside class="plan-panel">
      <div class="h2">${ic("map", "fill cyan", 22)}แผน ${p.planVersion ? `<span class="badge soft mono tiny">v${p.planVersion}</span>` : `<span class="badge soft tiny">ยังไม่มี</span>`}</div>
      <div><div class="lbl">Logline</div><div>${plan?.logline ? esc(plan.logline) : `<span class="muted">${esc(p.synopsis || "ยังไม่มีแผน — ส่งข้อความแรกให้ Gemini")}</span>`}</div></div>
      ${plan?.structure?.length ? `<div><div class="lbl" style="margin-bottom:6px">โครง</div><div class="col" style="gap:6px">${plan.structure.map((s, i) => `<div class="struct-row">${ic(icons[i % icons.length], `fill ${colors[i % colors.length]}`, 20)}<span class="bold">${esc(s.label)}</span><span class="ml-auto muted small">ช็อต ${s.shots.length > 1 ? `${s.shots[0]}–${s.shots.at(-1)}` : s.shots[0] || "-"}</span></div>`).join("")}</div></div>` : ""}
      <div class="plan-foot">
        <div class="between"><span class="muted">ช็อต</span><span class="bold">${shots.length} · รวม ${total} วิ</span></div>
        <div class="between"><span class="muted">ตัวละคร</span><span class="bold">${chars}</span></div>
        ${plan ? `<div class="row ok s13 bold">${ic("verified", "fill")}JSON ผ่าน schema</div>` : `<div class="row muted s13">${ic("pending", "", 18)}รอแผนจาก Gemini</div>`}
        <button class="btn primary block" data-act="projView" data-arg="shots" ${shots.length ? "" : "disabled"}>ใช้แผนนี้${ic("arrow_forward", "", 20)}ตาราง Shot</button>
      </div>
    </aside>
  </div>`;
}
function shotsView(p) {
  const shots = p.shots || []; const fam = p.videoFamily || "veo_free";
  const famObj = VIDEO_FAMILIES.find((f) => f.id === fam) || VIDEO_FAMILIES[0];
  const est = estimateCredits(shots, fam); const credits = S.state.flow.credits;
  const over = false; // เครดิตเป็นข้อมูลประกอบ ไม่บล็อกการส่งคิว (โมเดลฟรีเจนได้ฟรี — Flow เป็นคนตัดสินตอนรันจริง)
  let anyBlock = false;
  const rows = shots.map((s) => {
    const secEff = shotSeconds(fam, s.sec); const fixed = Boolean(famObj.fixedSeconds);
    const words = countWords(s.dialogue); const lim = dialogueLimits(secEff);
    const blockW = words > lim.block; const near = words > lim.warn; if (blockW) anyBlock = true;
    const cc = blockW ? "var(--err)" : near ? "var(--warn)" : "var(--muted)";
    const counter = words === 0 ? "ไม่มีบทพูด" : `${words}/${lim.warn} คำ${blockW ? " · บล็อกส่งคิว" : near ? " · เกิน" : ""}`;
    const stMap = { draft: ["ร่าง", "edit_note", "var(--gray)"], queued: ["รอคิว", "hourglass_empty", "var(--warn)"], image: ["ภาพ", "image", "var(--info)"], video: ["วิดีโอ", "videocam", "var(--info)"], done: ["เจนแล้ว", "check_circle", "var(--ok)"], failed: ["ล้มเหลว", "error", "var(--err)"], skipped: ["ข้าม", "money_off", "var(--warn)"] };
    const [sl, si, sc] = stMap[s.status] || stMap.draft;
    return `<div class="shot-row shots-cols ${S.selectedShot === s.id ? "selected" : ""}" data-shot="${s.id}">
      <div class="shot-n" data-act="selectShot" data-arg="${s.id}" title="เลือกช็อต">${s.n}</div>
      <div class="col" style="gap:2px">${fixed
        ? `<select class="select" disabled title="${esc(famObj.label)} เจนได้เฉพาะ 8 วิ — ทุกช็อตเป็น 8 วิ (แผน AI วางไว้ ${Number(s.sec) || 8} วิ ยังเก็บไว้ สลับโมเดลอื่นจะกลับมา)"><option>8</option></select>${Number(s.sec) && Number(s.sec) !== 8 ? `<span class="tiny muted" title="ความยาวที่ AI วางไว้ในแผน">แผน ${s.sec} วิ</span>` : ""}`
        : `<select class="select" data-shot-field="sec" data-arg="${s.id}" title="8 วิ = ${esc(famObj.videoLabel || famObj.label)} · 4/6/10 วิ = Omni Flash (เสียเครดิต)">${SHOT_SECONDS.map((x) => `<option ${Number(s.sec) === x ? "selected" : ""}>${x}</option>`).join("")}</select>${resolveShotModel(fam, s.sec).credits ? `<span class="tiny warn bold">${resolveShotModel(fam, s.sec).credits} เครดิต</span>` : ""}`}</div>
      <div class="col" style="gap:2px"><div class="inline-edit" contenteditable="true" data-shot-field="visual" data-arg="${s.id}" data-placeholder="เฟรมแรกของช็อต (อังกฤษ)" title="เฟรมแรกของช็อต — ส่งให้ Flow ตรงนี้ (ภาษาอังกฤษ)">${esc(s.visual)}</div>${s.visual_th ? `<div class="tiny muted">${esc(s.visual_th)}</div>` : ""}</div>
      <div class="col" style="gap:2px"><div class="inline-edit" contenteditable="true" data-shot-field="motion" data-arg="${s.id}" data-placeholder="การกระทำ+กล้องตลอดช็อต (อังกฤษ)" title="สิ่งที่เกิดขึ้นตลอดช็อต — ส่งให้ Flow ตรงนี้ (ภาษาอังกฤษ)">${esc(s.motion)}</div>${s.motion_th ? `<div class="tiny muted">${esc(s.motion_th)}</div>` : ""}${s.continuity ? `<div class="tiny muted" title="ต่อจากช็อตก่อน">${ic("link", "", 12)} ${esc(s.continuity)}</div>` : ""}<div class="tiny muted" title="ขนาดช็อต (framing) และ prop ที่ใช้ — จากแผน หรือเดาจาก visual">${ic("crop", "", 12)} ${framingOf(s)}${(s.props || []).length ? ` · ${ic("category", "", 12)} ${esc((s.props || []).join(", "))}` : ""}</div><div class="tiny ${s.start ? "muted" : "warn"}" title="ตำแหน่งทุกตัวละครในเฟรมแรก (อังกฤษ) — ต้องเท่ากับ end ของช็อตก่อน">${ic("play_arrow", "", 12)} <span class="inline-edit" contenteditable="true" data-shot-field="start" data-arg="${s.id}" data-placeholder="start: ใครอยู่ตรงไหนในเฟรมแรก">${esc(s.start || "")}</span></div><div class="tiny ${s.end ? "muted" : "warn"}" title="ตำแหน่งทุกตัวละครในเฟรมสุดท้าย (อังกฤษ) — ช็อตถัดไปเริ่มจากตรงนี้">${ic("stop", "", 12)} <span class="inline-edit" contenteditable="true" data-shot-field="end" data-arg="${s.id}" data-placeholder="end: ใครอยู่ตรงไหนในเฟรมสุดท้าย">${esc(s.end || "")}</span></div></div>
      <div class="col" style="gap:4px"><div class="inline-edit ${blockW ? "err" : ""}" contenteditable="true" data-shot-field="dialogue" data-arg="${s.id}" data-placeholder="(ไม่มีบทพูด)">${esc(s.dialogue)}</div><div class="row" style="gap:6px"><div class="counter" style="--c:${cc}">${counter}</div>${s.dialogue && (s.characters || []).length ? (() => { const pc = (p.characters || []).filter((c) => (s.characters || []).includes(c.name)); const cur = shotSpeaker(pc.length ? pc : (s.characters || []).map((n) => ({ name: n })), s)?.name || s.characters[0]; const gsym = (n) => { const c = pc.find((x) => x.name === n); return c ? (voiceProfile(c.voice, c).gender === "female" ? "♀" : "♂") : ""; }; return `<select class="select pill ${s.speaker ? "" : "warn"}" data-shot-field="speaker" data-arg="${s.id}" title="${s.speaker ? "ใครพูด (เสียงตามเพศของตัวละคร)" : "ยังไม่ได้ระบุคนพูด — ระบบเดาให้ กดเลือกเพื่อยืนยัน"}" style="font-size:11px;padding:1px 6px">${(s.characters || []).map((n) => `<option value="${esc(n)}" ${cur === n ? "selected" : ""}>🗣 ${esc(n)} ${gsym(n)}</option>`).join("")}</select>`; })() : ""}</div></div>
      <div class="row wrap" style="gap:4px;padding-top:2px">${(s.characters || []).map((c) => `<span class="chip tag">${ic("face", "fill cyan", 14)}${esc(c)}</span>`).join("") || `<span class="muted small">—</span>`}</div>
      <div class="inline-edit muted" contenteditable="true" data-shot-field="scene" data-arg="${s.id}" data-placeholder="สถานที่" title="ชื่อสถานที่ — ช็อตที่อยู่ที่เดียวกันต้องใช้ชื่อเดียวกันเป๊ะ">${esc(s.scene || "")}</div>
      <div class="shot-status">${s.image?.url ? `<div class="mini"><img class="thumb" src="${esc(s.video?.thumbUrl || s.image.url)}" alt="" data-act="lightbox" data-arg="${esc(s.video?.url || s.image.url)}"></div>` : ""}<span class="badge status" style="--c:${sc}">${ic(si, "fill", 15)}${sl}</span>${s.status === "done" ? `<button class="btn link" data-act="regenShot" data-arg="${s.id}">${ic("replay", "", 14)}เจนใหม่</button>` : ""}</div>
    </div>`;
  }).join("");
  const blocked = over || anyBlock || !shots.length || ["queued", "generating"].includes(p.status);
  const reason = over ? `เครดิตไม่พอ (มี ${credits} ต้องใช้ ${est.total})` : anyBlock ? "บทพูดเกินขีดในบางช็อต" : !shots.length ? "ยังไม่มีช็อต" : ["queued", "generating"].includes(p.status) ? "อยู่ในคิวแล้ว" : "";
  const sel = S.selectedShot && shots.find((s) => s.id === S.selectedShot);
  const chars = (p.characters || []).filter((c) => c?.name);
  const sheetOf = (c) => c.sheetUrl || S.state.characters.find((x) => x.id === c.characterId)?.sheetUrl || null;
  const missing = chars.filter((c) => !sheetOf(c)).length;
  const queueBusy = S.state.queue.items.some((i) => i.projectId === p.id && ["generating", "assembling"].includes(i.status));
  const busyChars = Boolean(p.runtime?.characterStage && p.runtime.characterStage !== "done") || queueBusy; // ปุ่มตัวละครกับฉากแยกกัน กดพร้อมกันได้
  const busyLocs = Boolean(p.runtime?.locationStage && p.runtime.locationStage !== "done") || queueBusy;
  const charStrip = `<div class="card p14" style="flex-direction:row;align-items:center;gap:12px;flex-wrap:wrap">
      <span class="h3">${ic("face", "fill cyan", 20)}ตัวละคร <span class="muted small" style="font-weight:400">— สร้าง sheet ก่อน แล้วแนบทุกฉากเพื่อล็อกรูปลักษณ์ · ภาษาพูด: <b>${esc((LANGUAGES.find((l) => l.id === (p.language || "th")) || LANGUAGES[0]).label)}</b></span></span>
      ${chars.map((c) => `<div class="row" style="gap:8px;padding:4px 10px 4px 4px;border:1px solid var(--border);border-radius:999px"><span class="placeholder" style="width:34px;height:44px;border-radius:8px;overflow:hidden;font-size:9px">${sheetOf(c) ? `<img class="thumb" src="${esc(sheetOf(c))}" alt="" data-act="lightbox" data-arg="${esc(sheetOf(c))}" style="cursor:zoom-in">` : "?"}</span><div><div class="bold s13">${esc(c.name)} <span class="muted" style="font-weight:400">${voiceProfile(c.voice || S.state.characters.find((x) => x.id === c.characterId)?.voice, c).gender === "male" ? "♂ ชาย" : "♀ หญิง"}</span></div><div class="tiny ${sheetOf(c) ? "ok" : "warn"}">${sheetOf(c) ? "มี sheet" : "ยังไม่มี sheet"}${c.size ? "" : ` · <span class="warn" title="ไม่มีขนาดจริง → โมเดลเดาสเกลใหม่ทุกช็อต กรอกในหน้า Brief (แก้ Brief)">ยังไม่มีขนาด</span>`}${c.palette ? "" : ` · <span class="warn" title="ไม่มีสีเจาะจง (hex) → สีเปลี่ยนทุกช็อต กรอกในหน้า Brief (แก้ Brief)">ยังไม่มีสี</span>`}</div></div><button class="btn link" data-act="pickProjectCharacter" data-arg="${esc(c.name)}" title="เลือกดีไซน์จากคลัง">${ic("photo_library", "", 15)}</button>${(p.runtime?.busyItems || []).includes(`${p.id}#chars:${c.name}`) ? `<button class="btn link err" data-act="stopItem" data-arg="${esc(`${p.id}#chars:${c.name}`)}" title="หยุดเฉพาะตัวนี้ (ตัวอื่นทำต่อ)">${ic("stop", "fill", 15)}</button>` : `<button class="btn link" data-act="regenCharacter" data-arg="${esc(c.name)}" title="${sheetOf(c) ? "ไม่ชอบดีไซน์? เจน sheet ตัวนี้ใหม่" : "สร้าง sheet ตัวนี้"}" ${busyChars ? "disabled" : ""}>${ic(sheetOf(c) ? "replay" : "auto_fix_high", "", 15)}</button>`}</div>`).join("") || `<span class="muted s13">ยังไม่มีตัวละคร — แผนจาก Gemini จะเติมให้ หรือเพิ่มใน Brief</span>`}
      <div class="ml-auto row">${p.runtime?.characterStage && p.runtime.characterStage !== "done" ? `<span class="row info s13 bold"><span class="dot"></span>${esc(p.runtime.characterStage)}</span>` : ""}<button class="btn sm ${missing ? "primary" : ""}" data-act="generateCharacters" ${chars.length && !busyChars ? "" : "disabled"}>${ic("auto_fix_high", "fill", 18)}${missing ? `สร้างตัวละครทั้งหมดใน Flow (${missing})` : "สร้าง sheet ใหม่ทั้งหมด"}</button></div>
    </div>`;
  const locs = projectLocations(p);
  const props = projectProps(p);
  const locMissing = locs.filter((l) => !l.url).length + props.filter((x) => !x.url).length; // ปุ่มใหญ่ = สร้างทุกสถานที่/prop ที่ยังไม่มีภาพ
  const propChips = props.map((x) => `<div class="row" style="gap:8px;padding:4px 10px 4px 4px;border:1px dashed var(--border);border-radius:999px" title="prop (set piece) — ของชิ้นใหญ่ที่ตัวละครใช้ สร้างภาพอ้างอิงแนบทุกช็อตที่ใช้${x.size ? ` · ${esc(x.size)}` : ""}"><span class="placeholder" style="width:34px;height:44px;border-radius:8px;overflow:hidden;font-size:9px">${x.url ? `<img class="thumb" src="${esc(x.url)}" alt="" data-act="lightbox" data-arg="${esc(x.url)}" style="cursor:zoom-in">` : "?"}</span><div><div class="bold s13">${ic("category", "", 14)} ${esc(x.name)}</div><div class="tiny ${x.url ? "ok" : "warn"}">${x.url ? "มีภาพอ้างอิง" : "จะสร้างตอนส่งคิว"} · ช็อต ${x.shots.join(", ") || "-"}${x.palette ? "" : " · <span class=\"warn\">ไม่มีสี</span>"}</div></div>${(p.runtime?.busyItems || []).includes(`${p.id}#props:${x.key}`) ? `<button class="btn link err" data-act="stopItem" data-arg="${esc(`${p.id}#props:${x.key}`)}" title="หยุดเฉพาะชิ้นนี้">${ic("stop", "fill", 15)}</button>` : `<button class="btn link" data-act="regenLocation" data-arg="${esc(x.key)}" title="${x.url ? "ไม่ชอบดีไซน์? เจนภาพ prop นี้ใหม่" : "สร้างภาพ prop นี้ตอนนี้"}" ${busyLocs ? "disabled" : ""}>${ic(x.url ? "replay" : "auto_fix_high", "", 15)}</button>`}</div>`).join("");
  const locStrip = (locs.length || props.length) ? `<div class="card p14" style="flex-direction:row;align-items:center;gap:12px;flex-wrap:wrap">
      <span class="h3">${ic("landscape", "fill warn", 20)}ฉาก/สถานที่ + prop <span class="muted small" style="font-weight:400">— สถานที่ที่ใช้ ≥ 2 ช็อตและ prop ทุกชิ้นจะสร้าง "ภาพอ้างอิง" ตอนส่งเข้าคิว แล้วแนบให้ storyboard ทุกช็อตที่ใช้ (หน้าตาเหมือนกันทุกคลิป)</span></span>
      ${locs.map((l) => `<div class="row" style="gap:8px;padding:4px 10px 4px 4px;border:1px solid var(--border);border-radius:999px"><span class="placeholder" style="width:${p.aspect === "16:9" ? "56" : "34"}px;height:44px;border-radius:8px;overflow:hidden;font-size:9px">${l.url ? `<img class="thumb" src="${esc(l.url)}" alt="" data-act="lightbox" data-arg="${esc(l.url)}" style="cursor:zoom-in">` : "?"}</span><div><div class="bold s13">${esc(l.name)}</div><div class="tiny ${l.url ? "ok" : l.shots.length >= 2 ? "warn" : "muted"}">${l.url ? "มีภาพฉากอ้างอิง" : l.shots.length >= 2 ? "จะสร้างตอนส่งคิว" : "ใช้ช็อตเดียว — ไม่สร้างอัตโนมัติ"} · ช็อต ${l.shots.join(", ") || "-"}</div></div><button class="btn link" data-act="pickProjectLocation" data-arg="${esc(l.key)}" title="เลือกภาพฉากจากคลัง">${ic("photo_library", "", 15)}</button>${(p.runtime?.busyItems || []).includes(`${p.id}#locs:${l.key}`) ? `<button class="btn link err" data-act="stopItem" data-arg="${esc(`${p.id}#locs:${l.key}`)}" title="หยุดเฉพาะฉากนี้ (ฉากอื่นทำต่อ)">${ic("stop", "fill", 15)}</button>` : `<button class="btn link" data-act="regenLocation" data-arg="${esc(l.key)}" title="${l.url ? "ไม่ชอบดีไซน์? เจนภาพฉากนี้ใหม่" : "สร้างภาพฉากนี้ตอนนี้"}" ${busyLocs ? "disabled" : ""}>${ic(l.url ? "replay" : "auto_fix_high", "", 15)}</button>`}</div>`).join("")}
      ${propChips}
      <div class="ml-auto row">${p.runtime?.locationStage && p.runtime.locationStage !== "done" ? `<span class="row info s13 bold"><span class="dot"></span>${esc(p.runtime.locationStage)}</span>` : ""}<button class="btn sm ${locMissing ? "primary" : ""}" data-act="generateLocations" ${(locs.length || props.length) && !busyLocs ? "" : "disabled"}>${ic("auto_fix_high", "fill", 18)}${locMissing ? `สร้างฉากทั้งหมดใน Flow (${locMissing})` : "สร้างฉากใหม่ทั้งหมด"}</button></div>
    </div>` : "";
  // สไตล์ภาพยนตร์ (project.imageStyle) — สไตล์เดียวใช้กับ sheet/ฉาก/prop/เฟรมแรก/วิดีโอ ผ่าน styleSpec; เปลี่ยนได้ที่นี่โดยไม่ต้องกลับไป Brief
  const hasSheet = (p.characters || []).some((c) => c.sheetUrl || S.state.characters.find((x) => x.id === c.characterId)?.sheetUrl);
  const styleBar = `<div class="card p14" style="flex-direction:row;align-items:center;gap:12px;flex-wrap:wrap">
      <span class="h3">${ic("movie", "fill pink", 20)}สไตล์ภาพยนตร์</span>
      <select class="select pill" data-act-change="imageStyle" title="สไตล์เดียวใช้กับ sheet ตัวละคร ภาพฉาก prop เฟรมแรก และวิดีโอทุกช็อต">${(p.imageStyle && !allImageStyles().includes(p.imageStyle) ? [p.imageStyle, ...allImageStyles()] : allImageStyles()).map((s) => `<option value="${esc(s)}" ${(p.imageStyle || DEFAULT_IMAGE_STYLE) === s ? "selected" : ""}>${esc(s)}${customStyleNames().includes(s) ? " ✎" : ""}</option>`).join("")}<option value="__custom__">＋ เพิ่มตัวเลือกอื่น…</option></select>
      <span class="muted small">${esc(styleSpec(p.imageStyle).render.split(";")[0])} — ใช้กับ sheet / ฉาก / prop / ทุกช็อต${hasSheet ? " · เปลี่ยนสไตล์แล้วควรสร้าง sheet และฉากใหม่ให้ตรงกัน" : ""}</span>
    </div>`;
  return `<div class="col" style="gap:12px">
    ${styleBar}
    ${charStrip}
    ${locStrip}
    <div class="summary-bar">
      <span class="row" style="gap:6px">${ic("view_carousel", "cyan")}${shots.length} ช็อต = <b>${est.seconds} วิ</b></span>
      <span class="row" style="gap:6px"><span class="muted">โมเดล</span><select class="select pill" data-act-change="videoFamily" title="${esc(famObj.note || "")}">${VIDEO_FAMILIES.map((f) => `<option value="${f.id}" ${fam === f.id ? "selected" : ""} ${f.available === false ? "disabled" : ""}>${f.label} · ${(f.durations || [8]).join("/")} วิ · ${f.credits} เครดิต${f.available === false ? " · รอ key" : ""}</option>`).join("")}</select>${famObj.hint ? `<span class="tiny warn bold" title="${esc(famObj.note || "")}">${ic("lightbulb", "fill", 14)} ${esc(famObj.hint)}</span>` : ""}</span>
      <span class="row" style="gap:6px">${ic("bolt", "fill pink")}${est.free ? `<b class="total ok">ฟรี</b><span class="muted">ภาพ + วิดีโอ ${VIDEO_FAMILIES.find((f) => f.id === fam)?.label || ""} ไม่หักเครดิต</span>` : `วิดีโอ <b class="total">${est.videos}</b><span class="muted"> เครดิต (ช็อต ${est.paidShots.join(", ")} ใช้ Omni Flash · ภาพฟรี)</span>`}${Number.isFinite(credits) ? `<span class="muted">· มี ${credits}</span>` : ""}</span>
      <div class="ml-auto row">${queueBusy ? `<span class="row info s13 bold"><span class="dot"></span>กำลังเจน</span><button class="btn danger xs" data-act="stopProject" data-arg="queue" title="หยุดเฉพาะคิวเจนของโปรเจกต์นี้">${ic("stop", "fill", 14)}</button>` : ""}${reason ? `<span class="row err small bold" style="gap:4px">${ic("block", "fill", 16)}${reason}</span>` : ""}${(() => { const done = shots.filter((s) => s.status === "done").length; const next = shots.find((s) => s.status !== "done"); const busy = S.state.queue.items.some((i) => i.projectId === p.id && ["queued", "generating", "assembling"].includes(i.status)); return done && next && !busy ? `<button class="btn ok sm" data-act="resumeProject" data-arg="${p.id}" ${blocked ? "disabled" : ""} title="ข้ามช็อตที่เจนแล้ว ${done} ช็อต เจนต่อจากช็อต ${next.n} จนจบแล้วประกอบ">${ic("restart_alt", "fill", 20)}เจนต่อ (Resume) จากช็อต ${next.n}</button>` : ""; })()}<button class="btn primary sm" data-act="submitQueue" ${blocked ? "disabled" : ""}>${ic("rocket_launch", "fill", 20)}ส่งเข้าคิว</button></div>
    </div>
    <div class="col" style="gap:8px">
      <div class="shots-cols shots-head"><div>#</div><div>วิ</div><div>ภาพ (visual)</div><div>การเคลื่อนไหว (motion)</div><div>บทพูด (≤ วิ×3 คำ)</div><div>ตัวละคร</div><div>สถานที่ (scene)</div><div>สถานะ</div></div>
      ${rows || `<div class="empty" style="padding:40px"><div class="muted">ยังไม่มีช็อต — ใช้แผนจาก Gemini หรือกด "เพิ่มช็อต"</div></div>`}
    </div>
    <div class="tools">
      <button class="btn sm" data-act="addShot">${ic("add")}เพิ่มช็อต</button>
      <button class="btn sm" data-act="moveShot" data-arg="up" ${sel ? "" : "disabled"}>${ic("arrow_upward")}เลื่อนขึ้น</button>
      <button class="btn sm" data-act="moveShot" data-arg="down" ${sel ? "" : "disabled"}>${ic("arrow_downward")}เลื่อนลง</button>
      <button class="btn sm" data-act="removeShot" ${sel ? "" : "disabled"}>${ic("delete")}ลบช็อต</button>
      <button class="btn sm" data-act="geminiFixShot" ${sel ? "" : "disabled"}>${ic("auto_awesome", "fill violet")}ให้ Gemini แก้ช็อต${sel ? ` #${sel.n}` : "ที่เลือก"}</button>
      <button class="btn sm" data-act="showPrompts" ${sel ? "" : "disabled"}>${ic("code")}ดู prompt จริง</button>
      <label class="ml-auto row muted bold"><input type="checkbox" data-act-change="smoothScenes" ${p.smoothScenes ? "checked" : ""}>โหมดเนียนในซีน</label>
    </div>
  </div>`;
}

// ---- Characters
function pageCharacters() {
  const q = (S.charFilter || "").trim();
  const list = (S.state.characters || []).filter((c) => !q || c.name.includes(q) || (c.look || "").includes(q));
  const usedIn = (c) => S.state.projects.filter((p) => (p.characters || []).some((x) => x.characterId === c.id || x.name === c.name)).length;
  return `<section class="page">
    <div class="between" style="align-items:flex-end"><div><h1 class="h1">ตัวละคร</h1><div class="muted">คลัง character sheet ใช้ซ้ำได้ทุกเรื่อง</div></div>
      <div class="row"><div class="search" style="width:240px">${ic("search", "muted")}<input data-bind-local="charFilter" placeholder="ค้นหา…" value="${esc(q)}"></div><button class="btn primary" data-act="editCharacter">${ic("person_add", "", 20)}สร้างตัวละคร</button></div></div>
    <div class="char-grid">
      ${list.map((c) => `<div class="char-card" data-act="editCharacter" data-arg="${c.id}"><div class="sheet placeholder">${c.sheetUrl ? `<img class="thumb" src="${esc(c.sheetUrl)}" alt="">` : "sheet 3:4"}</div><span class="style">${esc(c.style || "-")}</span><div class="body"><div class="name">${esc(c.name)}</div><div class="row small muted" style="gap:4px">${ic("record_voice_over", "", 15)}${esc(c.voice || "-")}</div><div class="row small muted" style="gap:4px">${ic("movie", "", 15)}${usedIn(c) ? `ใช้ใน ${usedIn(c)} เรื่อง` : "ยังไม่ใช้"}</div></div></div>`).join("")}
      <div class="char-card add" data-act="editCharacter"><div class="col" style="align-items:center;gap:6px">${ic("add", "", 36)}สร้างตัวละคร</div></div>
    </div></section>`;
}

// ---- Queue
function pageQueue() {
  const q = S.state.queue; const items = q.items || [];
  const card = (it) => {
    const p = project(it.projectId); const [sl, si, sc] = STATUS_TH[it.status] || STATUS_TH.queued;
    const failed = it.shots.filter((s) => s.status === "failed"); const pct = it.total ? Math.round(it.done / it.total * 100) : 0;
    const stepChip = (kind, step) => { if (!step) return ""; const done = step.status === "done"; const halted = step.status === "stopped" || step.status === "failed"; const c = done ? "var(--ok)" : step.status === "failed" ? "var(--err)" : halted ? "var(--gray)" : "var(--info)"; const live = !done && !halted && step.startedAt ? Math.round((Date.now() - step.startedAt) / 1000) : null; return `<span class="step-chip" style="--c:${c}">${ic(kind === "image" ? "image" : "videocam", `fill ${done ? "" : "pulse"}`, 15)}${done ? `${Math.round((step.ms || 0) / 1000)}s` : `${esc(step.stage || "…")}${live != null ? ` ${live}s` : ""}`}</span>`; };
    const rows = it.shots.map((s) => {
      const st = s.status; const right = st === "done" ? `<span class="row ok bold" style="gap:4px">${ic("check_circle", "fill")}เสร็จ</span>` : st === "failed" ? `<span class="row err bold" style="gap:4px">${ic("error", "fill")}ล้มเหลว</span>` : st === "image" || st === "video" ? `<span class="row info bold" style="gap:4px"><span class="dot"></span>${st === "image" ? "ภาพ" : "วิดีโอ"}</span>` : st === "skipped" ? `<span class="row warn bold" style="gap:4px">${ic("money_off", "fill")}ข้าม</span>` : `<span class="muted">รอ</span>`;
      const running = st === "image" || st === "video";
      const step = st === "video" ? s.video : s.image;
      const liveSec = running && step?.startedAt ? Math.round((Date.now() - step.startedAt) / 1000) : 0;
      const stuck = running && liveSec > 600;
      // ปุ่ม "เจนใหม่แล้วทำต่อ" ขึ้นเฉพาะตอนมีปัญหา: ขั้นนั้นกำลัง retry / captcha / resume / ค้างนาน — ตอนเจนปกติไม่ต้องโชว์
      const troubled = running && (stuck || /retry|resume|ล้ม|error|ค้าง/i.test(String(step?.stage || ""))); // "mint captcha…" ปกติไม่นับ
      const resume = troubled ? `<button class="btn xs ${stuck ? "primary" : "s2"}" data-act="resumeShot" data-arg="${it.projectId}:${s.id}" title="ทิ้งงานที่ค้าง เจนช็อตนี้ใหม่ แล้วทำช็อตถัดไปต่อ">${ic("restart_alt", "", 15)}เจนใหม่แล้วทำต่อ</button>${stuck ? `<span class="tiny warn">${ic("warning", "fill", 13)} ค้างนาน ${Math.round(liveSec / 60)} นาที — ระบบจะเจนใหม่เองเมื่อเกิน ${st === "video" ? 12 : 6} นาที</span>` : ""}` : "";
      // ช็อตที่รอคิวขณะโปรเจกต์กำลังเจน (เช่น resume ช็อตเดียว) → แสดงจุดกะพริบ + ขั้นที่กำลังเตรียม ตรงแถวของช็อตนั้น
      const preparing = false; // animation รอเจนขึ้นเฉพาะช็อตที่กด "เจนใหม่แล้วทำต่อ" (s.prep) ไม่ใช่ทุกช็อตที่รอคิว
      const prepText = s.prep || (it.characterStage && it.characterStage !== "done" ? it.characterStage : it.locationStage && it.locationStage !== "done" ? it.locationStage : "เตรียมห้อง Flow…");
      const showPrep = preparing || (s.prep && st === "queued");
      const left = showPrep
        ? `${s.image?.status === "done" ? stepChip("image", s.image) : ""}<span class="row info" style="gap:6px"><span class="dots"><span></span><span></span><span></span></span>กำลังรอเจนภาพ · ${esc(prepText)}</span>`
        : s.waitVideo && st === "queued" ? `${stepChip("image", s.image)}<span class="row muted" style="gap:4px">${ic("hourglass_empty", "", 16)}รอคิววิดีโอ</span>`
        : s.image || s.video ? `${stepChip("image", s.image)}${stepChip("video", s.video)}` : `<span class="row" style="gap:4px">${ic("hourglass_empty", "", 16)}รอ lane</span>`;
      const rightCell = showPrep ? `<span class="row info bold" style="gap:4px"><span class="dot"></span>เตรียม</span>` : troubled ? `<span class="row err bold" style="gap:4px">${ic("error", "fill")}กรุณาลองใหม่</span>` : right;
      return `<div class="qrow ${(st === "draft" || st === "queued") && !preparing ? "muted" : ""}"><span class="bold">ช็อต ${s.n}</span><div class="row wrap" style="gap:8px">${left}${resume}</div>${rightCell}</div>`;
    }).join("");
    return `<div class="queue-card ${failed.length ? "error" : ""}">
      <div class="head"><span class="title">${esc(it.title)}</span><span class="kanit muted">${it.done}/${it.total}</span><span class="badge status" style="--c:${failed.length ? "var(--err)" : sc}">${ic(failed.length ? "error" : si, `fill ${it.status === "generating" ? "pulse" : ""}`, 15)}${failed.length ? `ล้มเหลว ${failed.length} ช็อต` : sl}</span><div class="progress h10"><div style="width:${pct}%"></div></div><button class="btn danger xs" data-act="cancelQueue" data-arg="${it.projectId}">${ic("close", "", 16)}ยกเลิก</button></div>
      ${it.characters?.length ? `<div class="row wrap" style="padding:8px 18px 0;gap:6px">${ic("face", "fill cyan", 16)}${it.characters.map((c) => `<span class="chip tag">${c.sheetUrl ? `<img src="${esc(c.sheetUrl)}" alt="" style="width:18px;height:24px;object-fit:cover;border-radius:4px">` : ic("help", "warn", 14)}${esc(c.name)}</span>`).join("")}${it.characterStage && it.characterStage !== "done" ? `<span class="row info small bold"><span class="dot"></span>${esc(it.characterStage)}</span>` : ""}${it.locationStage && it.locationStage !== "done" ? `<span class="row info small bold"><span class="dot"></span>${esc(it.locationStage)}</span>` : ""}</div>` : ""}
      <div class="rows">${rows}${failed.map((s) => `<div class="qrow" style="grid-template-columns:80px 1fr"><span class="bold">ช็อต ${s.n}</span><div><div class="err-box">${esc(s.error || "ไม่ทราบสาเหตุ")}</div><div class="row" style="margin-top:8px"><button class="btn xs primary" data-act="resumeShot" data-arg="${it.projectId}:${s.id}">${ic("restart_alt", "", 16)}เจนใหม่แล้วทำต่อ</button><button class="btn xs s2" data-act="retryShot" data-arg="${it.projectId}:${s.id}">${ic("replay", "", 16)}ลองใหม่ช็อตนี้</button><button class="btn xs s2" data-act="editShotFromQueue" data-arg="${it.projectId}:${s.id}">${ic("edit", "", 16)}แก้ prompt</button></div></div></div>`).join("")}
      <div class="qfoot"><span class="row" style="gap:4px">${ic("swap_horiz", "", 15)}ห้อง Flow: ${it.rooms || 0}${it.roomNote ? ` (${esc(it.roomNote)})` : ""}</span><span class="row" style="gap:4px">${ic("replay", "", 15)}retry ${it.retries || 0}/10</span>${["failed", "stopped"].includes(it.status) && !S.state.queue.running ? `<button class="btn xs primary ml-auto" data-act="resumeProject" data-arg="${it.projectId}">${ic("play_arrow", "fill", 15)}ทำต่อจากที่ค้าง</button>` : ""}${p ? `<button class="btn link ${["failed", "stopped"].includes(it.status) && !S.state.queue.running ? "" : "ml-auto"}" data-act="openProject" data-arg="${p.id}">เปิดโปรเจกต์ ${ic("arrow_forward", "", 14)}</button>` : ""}</div></div></div>`;
  };
  return `<section class="page gap16" style="max-width:1100px">
    <div class="row" style="gap:12px"><div style="margin-right:auto"><h1 class="h1">คิว</h1><div class="muted">Stop ทำงานภายในวินาที · abort ทุก lane</div></div>
      <span class="row s13 muted bold">พร้อมกัน <select class="select pill" data-act-change="concurrency">${[1, 2, 3, 4, 6, 8, 10].map((n) => `<option ${q.lanes === n ? "selected" : ""}>${n}</option>`).join("")}</select> งาน (เพดานรวมทั้งภาพและวิดีโอ)</span>
      <button class="btn primary" data-act="runQueue" ${items.length ? "" : "disabled"}>${ic("play_arrow", "fill", 20)}Run ทั้งหมด</button><button class="btn danger strong" data-act="stopQueue" title="หยุดทุกงานทันที (รวมตัวละคร/ฉาก และเคลียร์สถานะที่ค้าง)">${ic("stop", "fill", 20)}Stop</button></div>
    ${S.state.flow.sessionState !== "authenticated" ? `<div class="blocked-bar" style="--c:var(--warn)">${ic("warning", "fill", 20)}${S.state.flow.sessionState === "tab_ready" ? "มี session Flow แล้ว กำลังตรวจสอบ… (Run ได้เลย runner จะตรวจเอง)" : "Flow ยังไม่เชื่อมต่อ — เปิดแท็บ flow.google.com ที่ล็อกอิน แล้วกดรีเฟรชสถานะ"}<button class="btn ghost xs ml-auto" data-act="connectAll">${ic("sync", "", 16)}เชื่อมต่ออีกครั้ง</button><button class="btn ghost xs" data-act="refreshProviders">${ic("refresh", "", 16)}รีเฟรชสถานะ</button></div>` : ""}
    ${items.filter((i) => i.error).map((i) => `<div class="blocked-bar" style="--c:var(--err)">${ic("error", "fill", 20)}${esc(i.title)}: ${esc(i.error)}</div>`).join("")}
    ${items.length ? items.map(card).join("") : `<div class="empty"><span class="tile72 float">${ic("rocket_launch", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">คิวว่าง</div><div class="muted">ส่งโปรเจกต์จากตาราง Shot เข้าคิวก่อน</div><button class="btn" data-act="go" data-arg="project">ไปตาราง Shot ${ic("arrow_forward")}</button></div>`}
  </section>`;
}

// ---- Output
// หน้าผลงาน = แกลเลอรีโปรเจกต์ที่มีคลิป → คลิกเพื่อเปิดรายละเอียด (preview / timeline / ประกอบ)
function pageOutput() {
  const list = S.state.projects.filter((p) => p.final || p.shots?.some((s) => s.video?.url)).sort((a, b) => String(b.final?.at || b.updatedAt).localeCompare(String(a.final?.at || a.updatedAt)));
  if (!list.length) return `<section class="page"><h1 class="h1">ผลงาน</h1><div class="empty"><span class="tile72 float">${ic("movie", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">ยังไม่มีผลงาน</div><div class="muted" style="max-width:440px">เมื่อคิวเจนคลิปเสร็จ จะมาโชว์ที่นี่พร้อม timeline ให้ประกอบและ export</div><button class="btn" data-act="go" data-arg="queue">ไปหน้าคิว ${ic("arrow_forward")}</button></div></section>`;
  const p = S.outputId ? list.find((x) => x.id === S.outputId) : null;
  if (!p) {
    S.outputId = null;
    const card = (x) => { const clips = x.shots.filter((s) => s.video?.url); const done = x.final ? "ประกอบแล้ว" : `${clips.length}/${x.shots.length} คลิป`; const [label, icon, color] = STATUS_TH[x.status] || STATUS_TH.done; const thumb = x.final?.thumbUrl || clips[0]?.image?.url;
      return `<div class="proj-card ${x.aspect === "16:9" ? "landscape" : ""}" data-act="openOutput" data-arg="${x.id}">
        <div class="thumbwrap placeholder">${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="">` : "thumbnail"}<span class="kind">${kindLabel(x.kind)}</span><span class="badge solid status" style="--c:${x.final ? "var(--ok)" : color}">${ic(x.final ? "check_circle" : icon, "fill", 14)}${x.final ? "final" : label}</span>${x.final ? `<span class="badge soft" style="position:absolute;bottom:10px;left:10px">${ic("play_arrow", "fill", 14)}${Math.round(x.final.durationSeconds || 0)} วิ</span>` : ""}</div>
        <div class="body"><div class="title">${esc(x.title)}</div><div class="meta"><span class="row" style="gap:4px">${ic("view_carousel", "", 15)}${done}</span><span class="row" style="gap:4px">${ic("schedule", "", 15)}${fmtTime(x.final?.at || x.updatedAt)}</span><span class="mono">#${x.orderNo}</span></div><div class="between" style="margin-top:6px"><span class="next">เปิดผลงาน →</span><button class="btn link err" data-act="deleteProject" data-arg="${x.id}" title="ลบโปรเจกต์">${ic("delete", "", 15)}</button></div></div></div>`; };
    return `<section class="page"><div class="between" style="align-items:flex-end"><div><h1 class="h1">ผลงาน</h1><div class="muted">${list.length} โปรเจกต์ที่มีคลิป — เลือกเพื่อดู preview, ประกอบ, export</div></div><div class="row"><button class="btn" data-act="go" data-arg="history">${ic("history", "", 18)}ประวัติทั้งหมด</button></div></div><div class="gallery">${list.map(card).join("")}</div></section>`;
  }
  const clips = p.shots.filter((s) => s.video?.url); const total = clips.reduce((s, x) => s + (Number(x.sec) || 8), 0);
  const sel = S.tlSelected && clips.find((c) => c.id === S.tlSelected) ? clips.find((c) => c.id === S.tlSelected) : null;
  const src = sel ? sel.video.url : p.final?.url || clips[0]?.video?.url;
  const busy = S.state.queue.items.some((i) => i.projectId === p.id && ["generating", "assembling"].includes(i.status)) || p.status === "assembling";
  const asm = S.assemble[p.id] || (S.assemble[p.id] = { method: S.state.settings.assembleMethod || "auto", musicName: "", volume: S.state.settings.musicVolume ?? 0.18, exports: [p.aspect || "9:16"] });
  const music = S.state.music || [];
  const engines = S.state.assembleEngines || [];
  return `<section class="page gap16" style="max-width:1200px">
    <div class="row" style="gap:10px"><button class="icon-btn" data-act="closeOutput" title="กลับไปแกลเลอรี">${ic("arrow_back", "", 20)}</button><div style="margin-right:auto"><h1 class="h1">${esc(p.title)}</h1><div class="muted row" style="gap:6px">${ic("folder", "", 16)}${p.final ? `final.mp4 · ${Math.round(p.final.durationSeconds || total)} วิ · ${p.aspect} · ` : `${clips.length} คลิป · `}${esc(S.state.bridge.mediaDir)}/${p.orderNo}/</div></div>
      ${list.length > 1 ? `<select class="select pill" data-bind-local="outputId">${list.map((x) => `<option value="${x.id}" ${x.id === p.id ? "selected" : ""}>${esc(x.title)}</option>`).join("")}</select>` : ""}
      ${p.final ? `<button class="btn ${sel ? "ok" : ""}" data-act="viewFinal" title="เล่นไฟล์ที่รวมแล้ว (final.mp4)">${ic("smart_display", "fill", 20)}ดูผลงานที่รวมแล้ว</button>` : ""}<button class="btn" data-act="openFolder" data-arg="${p.id}">${ic("folder_open", "", 20)}เปิดโฟลเดอร์</button>${p.final ? `<a class="btn" href="${esc(p.final.url)}" download="${esc(p.title)}-final.mp4">${ic("download", "", 20)}Export</a>` : `<button class="btn" disabled>${ic("download", "", 20)}Export</button>`}<button class="btn primary" data-act="go" data-arg="post" ${p.final ? "" : "disabled"}>${ic("share", "fill", 20)}โพสต์</button><button class="btn danger xs" data-act="deleteProject" data-arg="${p.id}" title="ลบโปรเจกต์">${ic("delete", "", 16)}</button></div>
    ${p.runtime?.assembleStage ? `<div class="blocked-bar" style="--c:var(--info)"><span class="dot"></span>${esc(p.runtime.assembleStage)}</div>` : ""}
    ${p.final ? `<div class="row wrap s13 muted" style="gap:14px">${ic("check_circle", "fill ok", 16)} final ${esc(p.final.method || "")} · ${Math.round(p.final.durationSeconds || 0)} วิ · ${p.final.hasAudio === false ? `<span class="err">ไม่มีเสียง</span>` : "มีเสียง"}${p.final.music ? ` · เพลง ${esc(p.final.music)}` : ""}${p.final.srtUrl ? ` · <a href="${esc(p.final.srtUrl)}" download>ซับไตเติล .srt</a>` : ""}${p.final.exports?.["16:9"] ? ` · <a href="${esc(p.final.exports["16:9"])}" download>16:9</a>` : ""}${p.final.at ? ` · ${fmtTime(p.final.at)}` : ""}</div>` : ""}
    <div class="output-grid">
      <div class="preview-wrap"><div class="row s13" style="margin-bottom:6px;gap:8px">${sel ? `${ic("videocam", "", 16)}<span class="bold">ช็อต ${sel.n}</span><span class="muted">คลิปเดี่ยว</span>` : p.final ? `${ic("check_circle", "fill ok", 16)}<span class="bold ok">ผลงานที่รวมแล้ว (merged)</span><span class="muted">final.mp4 · ${Math.round(p.final.durationSeconds || total)} วิ</span>` : `${ic("info", "", 16)}<span class="muted">ยังไม่ได้ประกอบ — แสดงคลิปแรก</span>`}</div><div class="preview placeholder">${src ? `<video src="${esc(src)}" controls playsinline></video>` : `<span class="play">${ic("play_arrow", "fill", 36).replace("<span", '<span style="color:var(--grad-fg)"')}</span>`}</div></div>
      <div class="col" style="gap:12px">
        <div class="card p16"><div class="between"><span class="h3">${ic("view_timeline", "cyan", 20)}timeline</span><span class="muted s13">${total} วิ</span></div>
          <div class="tl-grid" style="grid-template-columns:repeat(${Math.min(4, Math.max(2, clips.length))},1fr)">${clips.map((c) => `<div class="tl placeholder ${p.aspect === "16:9" ? "landscape" : ""} ${sel ? (sel.id === c.id ? "active" : "") : ""}" data-act="tlSelect" data-arg="${c.id}" title="ช็อต ${c.n}: ${esc((c.visual || "").slice(0, 80))}">${c.video.thumbUrl || c.image?.url ? `<img class="thumb" src="${esc(c.video.thumbUrl || c.image.url)}" alt="">` : ""}<span class="tag">${c.n} · ${c.sec}s</span></div>`).join("")}</div>
          <div class="hint">${sel ? `กำลังดูช็อต ${sel.n} — <button class="btn link" data-act="tlSelect" data-arg="">ดู final</button>` : "คลิกช็อตเพื่อดูคลิปเดี่ยว"}</div>
          <div class="row small"><button class="btn xs s2" data-act="projView" data-arg="shots">${ic("drag_indicator", "", 15)}เรียง</button><button class="btn xs s2" disabled>${ic("content_cut", "", 15)}ตัด</button><button class="btn xs s2" data-act="regenShot" data-arg="${sel?.id || clips[0]?.id || ""}">${ic("replay", "", 15)}เจนใหม่</button></div></div>
        <div class="card p16 s13"><div class="h3">${ic("movie_edit", "pink", 20)}ประกอบ <span class="hint" style="font-weight:400">(อัตโนมัติหลังเจนเสร็จ — กดที่นี่เพื่อประกอบใหม่)</span></div>
          <label class="row bold"><input type="radio" name="asm" value="auto" data-asm="method" ${asm.method === "auto" ? "checked" : ""}>อัตโนมัติ <span class="muted" style="font-weight:400">ffmpeg → ถ้าล้มใช้ Flow</span></label>
          <label class="row bold"><input type="radio" name="asm" value="ffmpeg" data-asm="method" ${asm.method === "ffmpeg" ? "checked" : ""} ${engines.length ? "" : "disabled"}>ffmpeg <span class="muted" style="font-weight:400">${engines[0]?.label || "ไม่พบ"} · คงเสียงพูด + เพลง</span></label>
          <label class="row bold"><input type="radio" name="asm" value="flow" data-asm="method" ${asm.method === "flow" ? "checked" : ""}>Flow concat <span class="muted" style="font-weight:400">ต่อฝั่ง Google (ไม่ใส่เพลง)</span></label>
          <div class="between"><span class="row muted" style="gap:4px">${ic("music_note", "", 16)}เพลงประกอบ</span><div class="row"><select class="select pill" data-asm="musicName"><option value="">ไม่มี</option>${music.map((m) => `<option value="${esc(m.name)}" ${asm.musicName === m.name ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select><button class="btn xs s2" data-act="uploadMusic">${ic("upload", "", 14)}เพิ่มไฟล์</button></div></div>
          ${asm.musicName ? `<div class="between"><span class="muted">ระดับเสียงเพลง</span><div class="row"><input type="range" min="0" max="0.6" step="0.02" value="${asm.volume}" data-asm="volume" style="width:120px"><span class="mono small">${Math.round(asm.volume * 100)}%</span><button class="btn link" data-act="deleteMusic" data-arg="${esc(asm.musicName)}" title="ลบเพลงนี้">${ic("delete", "", 14)}</button></div></div>` : ""}
          <label class="row"><input type="checkbox" checked disabled>ซับไตเติล .srt จากบทพูด <span class="muted">(สร้างให้ทุกครั้ง อัปโหลดคู่คลิปได้)</span></label>
          <div class="row" style="gap:12px"><span class="muted">ส่งออก</span><label class="row"><input type="checkbox" data-asm="exp916" ${asm.exports.includes("9:16") ? "checked" : ""}>9:16</label><label class="row"><input type="checkbox" data-asm="exp169" ${asm.exports.includes("16:9") ? "checked" : ""}>16:9 (pad)</label></div>
          <button class="btn primary block" data-act="assemble" ${clips.length >= 1 && !busy ? "" : "disabled"}>${ic("auto_fix_high", "fill", 20)}${busy ? "กำลังทำงาน…" : p.final ? "ประกอบใหม่" : "ประกอบ"}</button></div>
      </div></div></section>`;
}

// ---- Settings
function pageSettings() {
  const st = S.state; const tabs = [["account", "บัญชี", "account_circle"], ["extension", "Extension", "extension"], ["folder", "โฟลเดอร์", "folder"], ["gen", "การเจน", "tune"], ["apikey", "API key สำรอง", "key"], ["about", "เกี่ยวกับ", "info"]];
  const t = S.settingsTab; const fl = flowInfo(); const gm = gemInfo(); const ex = extInfo();
  let body = "";
  if (t === "account") body = `<div class="grid-2">
    <div class="card"><div class="h3" style="font-size:17px">${ic("bolt", "fill", 24).replace("<span", `<span style="color:${fl.color}"`)}Flow</div><div class="kv"><span class="muted">สถานะ</span><span class="v">${esc(fl.label)}</span></div><div class="kv"><span class="muted">เครดิต</span><span class="v">${st.flow.credits ?? "—"}</span></div><div class="kv"><span class="muted">tier</span><span class="v">${esc(st.flow.tier || "—")}</span></div><div class="kv"><span class="muted">เช็คล่าสุด</span><span>${ago(st.flow.checkedAt)}</span></div><div class="hint">${esc(fl.fix)}</div><button class="btn sm s2" style="align-self:flex-start" data-act="openTab" data-arg="flow">${ic("open_in_new", "", 16)}เปิดแท็บ flow.google.com</button></div>
    <div class="card"><div class="h3" style="font-size:17px">${ic("auto_awesome", "fill", 24).replace("<span", `<span style="color:${gm.color}"`)}Gemini</div><div class="kv"><span class="muted">สถานะ</span><span class="v">${gm.title}</span></div><div class="kv"><span class="muted">โมเดล</span><span class="v">${esc(st.gemini?.model || "อ่านไม่ได้ (reload extension + แท็บ Gemini)")}</span></div><div class="kv"><span class="muted">ขีดจำกัด</span><span>${esc(gm.sub)}</span></div><div class="kv"><span class="muted">แท็บ</span><span>${gm.tab}</span></div><div class="hint">${esc(gm.fix)}</div><button class="btn sm s2" style="align-self:flex-start" data-act="openTab" data-arg="gemini">${ic("open_in_new", "", 16)}เปิดแท็บ gemini.google.com</button></div></div>`;
  if (t === "extension") body = `<div class="card" style="max-width:560px"><div class="h3" style="font-size:17px">${ic("extension", "fill", 24).replace("<span", `<span style="color:${ex.color}"`)}Extension</div><div class="kv"><span class="muted">เชื่อมต่อ</span><span class="v">${st.extension.connected ? "ใช่" : "ไม่"}</span></div><div class="kv"><span class="muted">version</span><span class="v mono">${esc(st.extension.version || "—")}</span></div><div class="kv"><span class="muted">compatible</span><span class="v">${st.extension.compatible ? "ok" : "—"}</span></div><div class="kv"><span class="muted">capability ที่ขาด</span><span class="mono small">${(st.extension.missing || []).join(", ") || "—"}</span></div><div class="kv"><span class="muted">installId</span><span class="mono small">${esc(st.extension.installId || "—")}</span></div><div class="kv"><span class="muted">ช่วง version ที่รับ</span><span class="mono small">${esc(st.extension.minimum || "")} – ${esc(st.extension.expected || "")}</span></div><div class="hint">${esc(ex.fix)}</div><div class="hint">วิธีติดตั้ง: chrome://extensions → Developer mode → Load unpacked → เลือกโฟลเดอร์ <span class="mono">extension/</span> ของโปรเจกต์ — แก้โค้ด extension แล้วต้องกด Reload เอง</div><button class="btn sm s2" style="align-self:flex-start" data-act="refreshProviders">${ic("refresh", "", 16)}รีเฟรชสถานะ</button><div class="hint">bridge: <span class="mono">127.0.0.1:${st.bridge.port}</span> · health: <a href="/api/health" target="_blank">/api/health</a></div></div>`;
  if (t === "folder") body = `<div class="card" style="max-width:640px"><div class="h3">${ic("folder", "fill warn", 22)}ที่เก็บไฟล์</div><div class="form"><label>media</label><input class="input" data-setting="mediaDir" value="${esc(st.settings.mediaDir)}"><label>data</label><span class="mono small muted">${esc(st.bridge.dataDir)}</span></div><div class="hint">โครง: <span class="mono">&lt;media&gt;/&lt;orderNo&gt;/{character,storyboard,shots,final}/</span> — เปลี่ยนแล้วมีผลกับงานใหม่</div></div>`;
  if (t === "gen") body = `<div class="card" style="max-width:640px"><div class="h3">${ic("tune", "fill cyan", 22)}การเจน</div><div class="form">
    <label>lane พร้อมกัน</label><select class="select" data-setting="concurrency" style="width:max-content">${[1, 2, 3, 4, 6, 8, 10].map((n) => `<option ${Number(st.settings.concurrency) === n ? "selected" : ""}>${n}</option>`).join("")}</select>
    <label>โหมดวิดีโอ</label><select class="select" data-setting="videoMode" style="width:max-content">${VIDEO_MODES.map((m) => `<option value="${m.id}" ${(st.settings.videoMode || "i2v") === m.id ? "selected" : ""}>${m.label} — ${m.desc}</option>`).join("")}</select>
    <label>เส้นทางส่งวิดีโอ</label><select class="select" data-setting="videoTransport" style="width:max-content"><option value="rpc" ${(st.settings.videoTransport || "rpc") === "rpc" ? "selected" : ""}>ผ่านแท็บ Flow (batchexecute) — เหมือนกดเจนในหน้าเว็บ (แนะนำ)</option><option value="rest" ${st.settings.videoTransport === "rest" ? "selected" : ""}>aisandbox-pa REST ตรง — ถูก 403 reCAPTCHA ตั้งแต่ 14/9/2569</option></select>
    <label>ยิงพร้อมกัน (ภาพ)</label><select class="select" data-setting="parallelImages" style="width:max-content">${[1, 2, 3, 4, 6, 8, 10].map((n) => `<option ${Number(st.settings.parallelImages ?? 3) === n ? "selected" : ""}>${n}</option>`).join("")}</select>
    <label>ยิงพร้อมกัน (วิดีโอ)</label><select class="select" data-setting="parallelVideos" style="width:max-content">${[1, 2, 3, 4, 6, 8, 10].map((n) => `<option ${Number(st.settings.parallelVideos ?? 3) === n ? "selected" : ""}>${n}</option>`).join("")}</select>
    <label>โมเดลเริ่มต้น</label><select class="select" data-setting="videoFamily" style="width:max-content">${VIDEO_FAMILIES.map((f) => `<option value="${f.id}" ${st.settings.videoFamily === f.id ? "selected" : ""} ${f.available === false ? "disabled" : ""}>${f.label} · ${(f.durations || [8]).join("/")} วิ · ${f.credits} เครดิต/ช็อต</option>`).join("")}</select>
    <label>เสียงถูกกรอง</label><select class="select" data-setting="audioFailurePreference" style="width:max-content"><option value="BLOCK_SILENCED_VIDEOS" ${st.settings.audioFailurePreference === "BLOCK_SILENCED_VIDEOS" ? "selected" : ""}>ทิ้งคลิปทั้งช็อต (BLOCK_SILENCED_VIDEOS)</option></select>
    <label>เป้าต่อวัน</label><input class="input" type="number" min="1" data-setting="dailyGoal" value="${st.settings.dailyGoal}" style="width:100px">
    <label>ประกอบอัตโนมัติ</label><select class="select" data-setting="assembleMethod" style="width:max-content"><option value="auto" ${st.settings.assembleMethod === "auto" ? "selected" : ""}>อัตโนมัติ (ffmpeg → Flow)</option><option value="ffmpeg" ${st.settings.assembleMethod === "ffmpeg" ? "selected" : ""}>ffmpeg เท่านั้น</option><option value="flow" ${st.settings.assembleMethod === "flow" ? "selected" : ""}>Flow concat เท่านั้น</option></select>
    <label>ffmpeg.exe (ถ้ามี)</label><input class="input" data-setting="ffmpegPath" value="${esc(st.settings.ffmpegPath || "")}" placeholder="ว่าง = ใช้ ffmpeg ในตัว (wasm, ช้ากว่าแต่ไม่ต้องติดตั้ง)" style="max-width:420px">
    <label>ระดับเสียงเพลง</label><input class="input" type="number" min="0" max="0.6" step="0.02" data-setting="musicVolume" value="${st.settings.musicVolume ?? 0.18}" style="width:100px"></div>
    <div class="hint">ffmpeg ในตัว: ${(st.assembleEngines || []).map((e) => e.label).join(", ") || "ไม่พบ tools/media-core"} — ประกอบ 4 คลิป ≈ 2 นาที (รันใน worker ไม่ค้าง bridge)</div>
    <div class="hint">กติกาจาก ref1: ไม่ล็อก mintCaptcha · ไม่ navigate แท็บต่อ job · retry ในห้อง 10 ครั้งแล้วเปิดห้องใหม่สูงสุด 10 ห้อง</div></div>`;
  if (t === "apikey") body = `<div class="card" style="max-width:640px"><div class="h3">${ic("key", "fill", 22)}Gemini API key สำรอง</div><div class="muted s13">ใช้เมื่อ Gemini web ชนขีดจำกัด — ยังไม่เปิดใช้ (adapter ที่ 2 ตาม blueprint) key จะถูกเก็บด้วย DPAPI ฝั่ง bridge ไม่ใช่ในเบราว์เซอร์</div><input class="input" placeholder="AIza…" disabled></div>`;
  if (t === "about") body = `<div class="card" style="max-width:640px"><div class="h3">${ic("info", "fill", 22)}BMKODE STORY</div><div class="kv"><span class="muted">bridge</span><span class="mono">v${st.bridge.version}</span></div><div class="kv"><span class="muted">พอร์ต</span><span class="mono">${st.bridge.port}</span></div><div class="kv"><span class="muted">เอกสาร</span><span class="mono small">docs/00-blueprint.md · docs/01-ui-plan.md</span></div></div>`;
  return `<section class="page gap16" style="max-width:960px"><h1 class="h1">ตั้งค่า</h1><div class="seg boxed" style="width:max-content">${tabs.map(([id, label, icon]) => `<button class="${t === id ? "active" : ""}" data-act="settingsTab" data-arg="${id}">${ic(icon, "", 17)}${label}</button>`).join("")}</div>${body}</section>`;
}

function pageHistory() {
  const list = [...S.state.projects].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const row = (p) => { const [label, icon, color] = STATUS_TH[p.status] || STATUS_TH.brief; const done = p.shots.filter((s) => s.status === "done").length; const est = estimateCredits(p.shots, p.videoFamily); return `<div class="shot-row" style="display:grid;grid-template-columns:52px 1fr 90px 110px 120px 140px 150px;gap:10px;align-items:center;cursor:pointer" data-act="openProject" data-arg="${p.id}">
      <span class="placeholder" style="width:44px;height:44px;border-radius:12px;overflow:hidden">${p.final?.thumbUrl ? `<img class="thumb" src="${esc(p.final.thumbUrl)}" alt="">` : ""}</span>
      <div><div class="kanit bold" style="font-size:15px">${esc(p.title)}</div><div class="small muted">${kindLabel(p.kind)} · ${PLATFORMS.find((x) => x.id === p.platform)?.label || ""} ${p.aspect} · <span class="mono">#${p.orderNo}</span>${p.error ? ` · <span class="err">${esc(String(p.error).slice(0, 80))}</span>` : ""}</div></div>
      <span class="badge status" style="--c:${color}">${ic(icon, "fill", 14)}${label}</span>
      <span class="small">${done}/${p.shots.length} ช็อต · ${lengthText(p)}</span>
      <span class="small muted">${est.free ? "ฟรี" : `${est.videos} เครดิต`}</span>
      <span class="small muted">${fmtTime(p.updatedAt)}</span>
      <span class="row small" style="gap:6px">${p.final ? `<a class="btn xs s2" href="${esc(p.final.url)}" target="_blank" rel="noopener" data-stop-nav>${ic("play_arrow", "", 14)}final</a><button class="btn xs s2" data-act="openFolder" data-arg="${p.id}">${ic("folder_open", "", 14)}</button>` : `<span class="muted">—</span>`}</span>
    </div>`; };
  return `<section class="page gap16"><div><h1 class="h1">ประวัติ</h1><div class="muted">ทุกโปรเจกต์ที่เคยสร้าง · คลิกเพื่อเปิดหน้าที่ค้างอยู่</div></div>
    ${list.length ? `<div class="col" style="gap:8px">${list.map(row).join("")}</div>` : `<div class="empty"><span class="tile72 float">${ic("history", "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">ยังไม่มีประวัติ</div></div>`}</section>`;
}

function pageLater() {
  const later = { post: ["โพสต์", "เฟส 3 · TikTok / YouTube", "เลือก final → ให้ Gemini เขียน caption/hashtag → prepare / post / schedule ผ่านบัญชีจาก extension", "share"], history: ["ประวัติ", "เฟส 2 · งานทั้งหมด + error explain", "ทุก job ที่เคยรัน ค้นได้ตามโปรเจกต์ / วัน / สถานะ พร้อมคำอธิบาย error เป็นภาษาไทย", "history"] }[S.page];
  return `<section class="page" style="gap:20px"><h1 class="h1">${later[0]}</h1><div class="empty"><span class="tile72 float">${ic(later[3], "fill violet", 38)}</span><div class="kanit bold" style="font-size:18px">${later[1]}</div><div class="muted" style="max-width:440px">${later[2]}</div><button class="btn" data-act="go" data-arg="output" style="margin-top:8px">ไปหน้าผลงาน${ic("arrow_forward")}</button></div></section>`;
}

// ---------------------------------------------------------------- log dock
function renderLogDock() {
  const L = S.log; const q = L.filter.trim();
  const rows = S.logs.filter((e) => L.tab === "dev" ? true : e.channel !== "dev").filter((e) => !q || e.message.includes(q)).slice(-150).reverse();
  const warns = S.logs.filter((e) => e.level === "warn").length; const errs = S.logs.filter((e) => e.level === "error").length;
  const last = [...S.logs].reverse().find((e) => e.channel !== "dev") || S.logs.at(-1);
  const icon = (e) => e.level === "error" ? ["error", "var(--err)"] : e.level === "warn" ? ["warning", "var(--warn)"] : e.channel === "dev" ? [e.meta?.ok === false ? "close" : "check", e.meta?.ok === false ? "var(--err)" : "var(--ok)"] : e.level === "debug" ? ["check", "var(--ok)"] : ["info", "var(--info)"];
  $("logdock").className = `logdock ${L.open ? "open" : ""}`;
  $("logdock").innerHTML = `${L.open ? `<div class="logpanel"><div class="bar"><button class="tab ${L.tab === "general" ? "active" : ""}" data-act="logTab" data-arg="general">ทั่วไป</button><button class="tab ${L.tab === "dev" ? "active" : ""}" data-act="logTab" data-arg="dev">Dev</button><div class="search">${ic("filter_list", "muted", 16)}<input data-bind-log placeholder="กรอง…" value="${esc(L.filter)}"></div><button class="icon-btn" style="width:30px;height:30px" data-act="copyLog" title="คัดลอกทั้งหมด">${ic("content_copy", "", 16)}</button><button class="icon-btn" style="width:30px;height:30px" data-act="clearLog" title="ล้าง">${ic("delete", "", 16)}</button></div>
    <div class="list">${rows.map((e) => { const [i, c] = icon(e); return `<div class="log-row ${e.channel === "dev" ? "dev" : ""}"><span class="mono muted">${clock(e.at)}</span>${ic(i, "fill", 16).replace("<span", `<span style="color:${c}"`)}<span class="msg">${esc(e.message)}</span><span class="mono muted">${e.meta?.ms != null ? `${e.meta.ms}ms` : esc(e.meta?.type || e.level)}</span></div>`; }).join("") || `<div class="hint" style="padding:10px">ไม่มีรายการ</div>`}</div></div>` : ""}
    <button class="logbtn" data-act="toggleLog"><span class="row kanit bold" style="gap:6px">${ic("terminal", "violet")}Log</span>${warns ? `<span class="row warn bold" style="gap:4px">${ic("warning", "fill", 16)}${warns}</span>` : ""}${errs ? `<span class="row err bold" style="gap:4px">${ic("error", "fill", 16)}${errs}</span>` : ""}<span class="muted mono tiny ellipsis" style="max-width:260px">${last ? esc(last.message) : "พร้อม"}</span><span class="chev">${ic(L.open ? "expand_more" : "expand_less", "", 18).replace("<span", '<span style="color:var(--grad-fg)"')}</span></button>`;
}

// ---------------------------------------------------------------- overlay (modal / lightbox / toast)
function renderOverlay() {
  let html = "";
  if (S.modal) html += renderModal(S.modal);
  if (S.lightbox) html += `<div class="lightbox" data-act="closeLightbox">${/\.mp4/i.test(S.lightbox) ? `<video src="${esc(S.lightbox)}" controls autoplay></video>` : `<img src="${esc(S.lightbox)}" alt="">`}</div>`;
  if (S.toast) html += `<div class="toast">${ic(S.toast.kind === "err" ? "error" : "check_circle", `fill ${S.toast.kind === "err" ? "err" : "ok"}`)}${esc(S.toast.text)}</div>`;
  $("overlay").innerHTML = html;
}
function renderModal(m) {
  const wrap = (inner, cls = "") => `<div class="modal-backdrop" data-act="closeModal"><div class="modal ${cls}" data-stop>${inner}</div></div>`;
  if (m.kind === "confirm") return wrap(`<h3>${ic(m.icon || "warning", "fill warn", 22)}${esc(m.title)}</h3><div class="muted">${esc(m.body || "")}</div><div class="actions"><button class="btn ghost" data-act="closeModal">ยกเลิก</button><button class="btn ${m.danger ? "danger strong" : "primary"}" data-act="confirmModal">${esc(m.okLabel || "ตกลง")}</button></div>`);
  if (m.kind === "prompt") return wrap(`<h3>${esc(m.title)}</h3><input class="input" id="modalInput" value="${esc(m.value || "")}" placeholder="${esc(m.placeholder || "")}"><div class="actions"><button class="btn ghost" data-act="closeModal">ยกเลิก</button><button class="btn primary" data-act="confirmModal">${esc(m.okLabel || "บันทึก")}</button></div>`);
  if (m.kind === "character") {
    const c = m.data;
    return wrap(`<h3>${ic("face", "fill cyan", 22)}${c.id ? "แก้ตัวละคร" : "สร้างตัวละคร"}</h3>
      <div style="display:grid;grid-template-columns:150px 1fr;gap:14px"><div class="placeholder" style="aspect-ratio:3/4;border-radius:14px;overflow:hidden">${c.sheetUrl ? `<img class="thumb" src="${esc(c.sheetUrl)}" alt="">` : "sheet 3:4"}</div>
      <div class="col"><input class="input bold" id="chName" value="${esc(c.name || "")}" placeholder="ชื่อตัวละคร"><textarea class="textarea" id="chLook" rows="4" placeholder="ลักษณะ หน้าตา เสื้อผ้า นิสัย (ใช้เจน character sheet)">${esc(c.look || "")}</textarea><input class="input s13" id="chSize" value="${esc(c.size || "")}" placeholder="ขนาดจริง (อังกฤษ) เช่น 35 cm tall cat — ใช้ล็อกขนาดทุกช็อต"><input class="input s13" id="chPalette" value="${esc(c.palette || "")}" placeholder="สีเจาะจงทุกส่วน + hex เช่น fur: orange #F28C28; collar: navy #1F3A93">
      <div class="row wrap"><select class="select pill" id="chStyle">${IMAGE_STYLES.map((s) => `<option ${c.style === s ? "selected" : ""}>${s}</option>`).join("")}</select><select class="select pill" id="chVoice">${VOICES.map((v) => `<option ${c.voice === v ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="row wrap"><button class="btn primary xs" data-act="genSheetModal">${ic("auto_fix_high", "fill", 16)}เจน character sheet ด้วย Flow</button><button class="btn ghost xs" data-act="uploadSheetModal">${ic("upload", "", 16)}อัปโหลดภาพอ้างอิง</button></div>
      <div class="hint">sheet จะถูกสร้างด้วย NARWHAL 3:4 แล้วใช้เป็น reference ทุกช็อต — ต้องเชื่อม Flow ก่อน</div></div></div>
      <div class="actions">${c.id ? `<button class="btn danger" data-act="deleteCharacter" data-arg="${c.id}" style="margin-right:auto">${ic("delete")}ลบ</button>` : ""}<button class="btn ghost" data-act="closeModal">ยกเลิก</button><button class="btn primary" data-act="saveCharacter">บันทึก</button></div>`);
  }
  if (m.kind === "customStyle") {
    // ป๊อปอัปเพิ่มสไตล์ภาพยนตร์ของผู้ใช้เอง — เก็บใน settings.customStyles (จำทุกโปรเจกต์) ลบได้เสมอ
    const list = S.state.settings?.customStyles || [];
    return wrap(`<h3>${ic("movie", "fill pink", 22)}เพิ่มสไตล์ภาพยนตร์</h3>
      <div class="col" style="gap:10px">
        <input class="input bold" id="csName" value="${esc(m.data?.name || "")}" placeholder="ชื่อสไตล์ เช่น Claymation, Ghibli 2D, Ukiyo-e" maxlength="60">
        <textarea class="textarea" id="csRender" rows="3" maxlength="600" placeholder="คำอธิบายการเรนเดอร์ (ภาษาอังกฤษ ใส่ไม่ใส่ก็ได้) เช่น: stop-motion clay animation, fingerprint texture on every surface, miniature set lighting, shallow depth of field">${esc(m.data?.render || "")}</textarea>
        <div class="hint">ระบบจะใส่เป็นบรรทัด STYLE ของทุก prompt (sheet / ฉาก / prop / เฟรมแรก / วิดีโอ) — ถ้าเว้นว่างจะเดาจากชื่อ (มีคำ 3D → CGI, 2D/cartoon → การ์ตูนแบน, anime → อนิเมะ, photo → ภาพถ่าย)</div>
        ${list.length ? `<div class="lbl bold small muted">สไตล์ที่เพิ่มไว้ (${list.length})</div><div class="col" style="gap:6px">${list.map((c) => `<div class="row" style="gap:8px;align-items:flex-start;padding:6px 10px;border:1px solid var(--border);border-radius:10px"><div class="col" style="gap:2px;flex:1;min-width:0"><div class="bold s13">${esc(c.name)}</div>${c.render ? `<div class="tiny muted" style="white-space:normal">${esc(c.render)}</div>` : ""}</div><button class="btn link" data-act="editCustomStyle" data-arg="${esc(c.name)}" title="แก้">${ic("edit", "", 15)}</button><button class="btn link err" data-act="deleteCustomStyle" data-arg="${esc(c.name)}" title="ลบสไตล์นี้ (โปรเจกต์ที่ใช้อยู่ยังคงชื่อเดิม)">${ic("delete", "", 15)}</button></div>`).join("")}</div>` : ""}
      </div>
      <div class="actions"><button class="btn ghost" data-act="closeModal">ยกเลิก</button><button class="btn primary" data-act="saveCustomStyle">${ic("add", "", 16)}บันทึกและใช้สไตล์นี้</button></div>`);
  }
  if (m.kind === "prompts") {
    const d = m.data;
    return wrap(`<h3>${ic("code", "", 22)}prompt จริงที่จะส่ง Flow · ช็อต ${esc(String(project(d.projectId)?.shots?.find((x) => x.id === d.shotId)?.n ?? ""))}</h3><div class="hint">โมเดล <span class="mono">${esc(d.model?.model || "")}</span> · ${d.model?.seconds || 8} วิ · ${d.model?.credits ?? "?"} เครดิต — ฟังก์ชันเดียวกับ runner (เห็นอย่างไรส่งอย่างนั้น)</div>
      <div class="lbl bold small muted">imagePrompt (storyboard)</div><pre class="md" style="margin:0"><code>${esc(d.imagePrompt)}</code></pre><div class="lbl bold small muted">videoPrompt</div><pre class="md" style="margin:0"><code>${esc(d.videoPrompt)}</code></pre>
      <div class="actions"><button class="btn ghost" data-act="copyText" data-arg="prompts">${ic("content_copy")}คัดลอก</button><button class="btn primary" data-act="closeModal">ปิด</button></div>`, "wide");
  }
  if (m.kind === "pickCharacter") {
    const action = m.targetName ? "pickProjectCharacterDone" : "pickCharacterDone";
    return wrap(`<h3>${ic("photo_library", "", 22)}เลือกจากคลัง</h3><div class="char-grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${(S.state.characters || []).map((c) => `<div class="char-card" data-act="${action}" data-arg="${c.id}"><div class="sheet placeholder">${c.sheetUrl ? `<img class="thumb" src="${esc(c.sheetUrl)}" alt="">` : "3:4"}</div><div class="body"><div class="name" style="font-size:15px">${esc(c.name)}</div><div class="small muted">${esc(c.voice || "")}</div></div></div>`).join("") || `<div class="hint">คลังว่าง</div>`}</div><div class="actions"><button class="btn ghost" data-act="closeModal">ปิด</button></div>`, "wide");
  }
  if (m.kind === "pickLocation") return wrap(`<h3>${ic("photo_library", "", 22)}เลือกฉากจากคลัง</h3><div class="char-grid" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr))">${(S.state.locationLibrary || []).map((l) => `<div class="char-card" data-act="${m.targetKey ? "pickProjectLocationDone" : "pickLocationDone"}" data-arg="${esc(l.id)}"><div class="sheet placeholder" style="aspect-ratio:16/9">${l.url ? `<img class="thumb" src="${esc(l.url)}" alt="">` : "scene"}</div><div class="body"><div class="name" style="font-size:15px">${esc(l.name)}</div><div class="small muted">จาก ${esc(l.projectTitle || "โปรเจกต์เดิม")}</div></div></div>`).join("") || `<div class="hint">คลังฉากยังว่าง — เมื่อสร้างหรือเจนฉากในโปรเจกต์ใดแล้ว ฉากจะมาอยู่ที่นี่</div>`}</div><div class="actions"><button class="btn ghost" data-act="closeModal">ปิด</button></div>`, "wide");
  return "";
}

// ---------------------------------------------------------------- actions
function go(page, extra = {}) { S.page = page; S.openPill = null; Object.assign(S, extra); render(); remember(); }

// ---------------------------------------------------------------- จำสถานะหน้าจอไว้ที่ bridge (เปิดแอปรอบหน้าไปต่อจุดเดิม) — ไม่ใช้ localStorage
let rememberTimer = null;
function remember(immediate = false) {
  if (MOCK || !S.restored) return;
  clearTimeout(rememberTimer);
  const run = () => send(MSG.UI_REMEMBER, {
    page: S.page, projView: S.projView, briefStep: S.briefStep, projectId: S.projectId, chatId: S.chatId, outputId: S.outputId || null,
    settingsTab: S.settingsTab, logOpen: S.log.open, logTab: S.log.tab, selectedShot: S.selectedShot, tlSelected: S.tlSelected || null,
    projectList: S.projectList, projectFilter: S.projectFilter,
    plannerDraft: S.plannerDraft, chatDraft: S.chatDraft, assemble: S.assemble, brief: S.brief ? { projectId: S.brief.projectId, step: S.briefStep, draft: S.brief.projectId ? null : S.brief } : null,
    roomFilter: S.roomFilter || null, charFilter: S.charFilter || null,
  });
  if (immediate) run(); else rememberTimer = setTimeout(run, 600);
}
window.addEventListener("beforeunload", () => remember(true));

function restoreUi(ui) {
  if (!ui || !ui.page) return;
  const st = S.state;
  const has = (id) => id && st.projects.some((p) => p.id === id);
  if (has(ui.projectId)) S.projectId = ui.projectId;
  if (ui.chatId && st.chats.some((c) => c.conversationId === ui.chatId)) S.chatId = ui.chatId;
  if (has(ui.outputId)) S.outputId = ui.outputId;
  if (ui.projView) S.projView = ui.projView;
  if (typeof ui.projectList === "boolean") S.projectList = ui.projectList;
  if (ui.projectFilter) S.projectFilter = ui.projectFilter;
  if (ui.settingsTab) S.settingsTab = ui.settingsTab;
  if (typeof ui.logOpen === "boolean") S.log.open = ui.logOpen;
  if (ui.logTab) S.log.tab = ui.logTab;
  if (ui.selectedShot) S.selectedShot = ui.selectedShot;
  if (ui.plannerDraft && typeof ui.plannerDraft === "object") S.plannerDraft = ui.plannerDraft;
  if (ui.chatDraft && typeof ui.chatDraft === "object") S.chatDraft = ui.chatDraft;
  if (ui.assemble && typeof ui.assemble === "object") S.assemble = ui.assemble;
  if (ui.roomFilter) S.roomFilter = ui.roomFilter;
  if (ui.charFilter) S.charFilter = ui.charFilter;
  if (ui.brief) {
    if (has(ui.brief.projectId)) S.brief = briefFromProject(st.projects.find((p) => p.id === ui.brief.projectId));
    else if (ui.brief.draft) S.brief = { ...newBriefDraft(), ...ui.brief.draft };
    S.briefStep = Math.min(4, Math.max(1, Number(ui.brief.step) || 1));
  }
  const page = ["dashboard", "brief", "chat", "project", "characters", "queue", "output", "settings", "post", "history"].includes(ui.page) ? ui.page : "dashboard";
  S.page = page === "brief" && !S.brief ? "dashboard" : page;
  S.resumedFrom = { page: S.page, at: ui.at };
  setTimeout(() => { if (S.page !== "dashboard") toast(`กลับมาต่อจากรอบที่แล้ว (${ui.at ? fmtTime(ui.at) : ""})`); }, 400);
}
function confirmDialog(opts, onOk) { S.modal = { kind: "confirm", ...opts, onOk }; render(); }
function promptDialog(opts, onOk) { S.modal = { kind: "prompt", ...opts, onOk }; render(); setTimeout(() => $("modalInput")?.focus(), 30); }
function submitComposer(kind, key) {
  const ta = $("main").querySelector(`textarea[data-composer="${kind}"]`); const text = (ta?.value || "").trim(); if (!text) return;
  const fromBrief = kind === "planner" && !!S.briefPromptText?.[key] && text === S.briefPromptText[key];
  if (fromBrief) delete S.briefPromptText[key];
  const atts = S.attachments[key] || [];
  send(MSG.CHAT_SEND, { conversationId: S.chatId, text, fromBrief, attachments: atts });
  if (kind === "planner") delete S.plannerDraft[key]; else delete S.chatDraft[key];
  delete S.attachments[key];
  if (ta) { ta.value = ""; ta.style.height = "auto"; }
  // ขึ้นข้อความเราทันที (optimistic) + บับเบิล "กำลังตอบ…" ฝั่ง Gemini จนกว่าคำตอบจะมา
  (S.chatMessages[S.chatId] ||= []).push({ id: `local_${Date.now()}`, role: "user", text, at: new Date().toISOString(), fromBrief, local: true, attachments: atts.map((a) => ({ name: a.name, mime: a.mime, dataUrl: a.dataUrl })) });
  S.pending[S.chatId] = { startedAt: Date.now() };
  S.typing = S.chatId;
  render();
}

const actions = {
  go: (arg) => { if (arg === "project") S.projectList = true; go(arg); },
  projectFilter: (arg) => { S.projectFilter = arg; render(); remember(); },
  closeProject: () => { S.projectList = true; render(); remember(); },
  pill: (arg) => { S.openPill = S.openPill === arg ? null : arg; renderHeader(); },
  closePill: () => { S.openPill = null; renderHeader(); },
  theme: () => { const next = $("app").dataset.theme === "dark" ? "light" : "dark"; $("app").dataset.theme = next; send(MSG.SETTINGS_UPDATE, { theme: next }); renderHeader(); },
  openTab: (arg) => send(MSG.PROVIDER_OPEN_TAB, { provider: arg }),
  toggleLog: () => { S.log.open = !S.log.open; renderLogDock(); remember(); },
  logTab: (arg) => { S.log.tab = arg; renderLogDock(); remember(); },
  copyLog: () => { navigator.clipboard?.writeText(S.logs.map((e) => `${e.at} [${e.level}] ${e.message}`).join("\n")); toast("คัดลอก log แล้ว"); },
  clearLog: () => { S.logs = []; send(MSG.LOG_CLEAR); renderLogDock(); },
  clearActivity: () => confirmDialog({ title: "ล้างประวัติการกระทำ?", danger: true, okLabel: "ล้าง", icon: "delete" }, () => send(MSG.ACTIVITY_CLEAR)),
  resumeActivity: (arg) => { const a = (S.state.activity || []).find((x) => x.id === arg); if (!a) return; if (a.projectId && S.state.projects.some((p) => p.id === a.projectId)) { S.projectId = a.projectId; if (a.page === "output") S.outputId = a.projectId; } if (a.conversationId && S.state.chats.some((c) => c.conversationId === a.conversationId)) S.chatId = a.conversationId; if (a.projView) S.projView = a.projView; if (a.projectId) S.projectList = false; go(a.page || "dashboard"); },
  newBrief: () => { S.brief = newBriefDraft(); go("brief", { briefStep: 1 }); },
  openProject: (arg) => { const p = project(arg); if (!p) return; S.projectId = p.id; S.projectList = false; const [, view] = NEXT_TH[p.status] || NEXT_TH.brief; if (view === "brief") { S.brief = briefFromProject(p); go("brief", { briefStep: 1 }); } else if (view === "queue") go("queue"); else if (view === "output") { S.outputId = p.id; go("output"); } else go("project", { projView: view }); },
  briefStep: (arg) => { S.briefStep = Number(arg); render(); remember(); },
  briefPrev: () => { S.briefStep = Math.max(1, S.briefStep - 1); render(); remember(); },
  briefNext: () => { if (S.briefStep < 4) { S.briefStep += 1; briefSave(true); render(); } else actions.briefPlan(); },
  briefSet: (arg, el) => { const key = el.dataset.key; S.brief[key] = arg; if (key === "platform") S.brief.aspect = PLATFORMS.find((x) => x.id === arg)?.aspect || S.brief.aspect; if (key === "kind" && arg === "film") S.brief.lengthChoice = "8"; briefSave(); render(); },
  addBriefChar: () => { S.brief.characters.push({ characterId: null, name: "", look: "", size: "", palette: "", voice: VOICES[0] }); render(); },
  removeBriefChar: (arg) => { S.brief.characters.splice(Number(arg), 1); briefSave(); render(); },
  pickCharacter: () => { S.modal = { kind: "pickCharacter" }; render(); },
  pickCharacterDone: (arg) => { const c = S.state.characters.find((x) => x.id === arg); if (c) S.brief.characters.push({ characterId: c.id, name: c.name, look: c.look, size: c.size || "", palette: c.palette || "", voice: c.voice, sheetUrl: c.sheetUrl }); S.modal = null; briefSave(); render(); },
  pickLocation: () => { S.modal = { kind: "pickLocation" }; render(); },
  pickLocationDone: (arg) => { const l = (S.state.locationLibrary || []).find((x) => x.id === arg); if (l && !(S.brief.locations || []).some((x) => x.id === l.id)) (S.brief.locations ||= []).push({ ...l }); S.modal = null; briefSave(); render(); },
  removeBriefLocation: (arg) => { (S.brief.locations || []).splice(Number(arg), 1); briefSave(); render(); },
  pickProjectCharacter: (arg) => { S.modal = { kind: "pickCharacter", targetName: arg }; render(); },
  pickProjectCharacterDone: (arg) => { const targetName = S.modal?.targetName; if (targetName) send("project.characterUse", { projectId: S.projectId, targetName, characterId: arg }); S.modal = null; render(); },
  pickProjectLocation: (arg) => { S.modal = { kind: "pickLocation", targetKey: arg }; render(); },
  pickProjectLocationDone: (arg) => { const targetKey = S.modal?.targetKey; if (targetKey) send("project.locationUse", { projectId: S.projectId, targetKey, libraryId: arg }); S.modal = null; render(); },
  genSheet: (arg) => {
    const c = S.brief?.characters?.[Number(arg)];
    if (!c) return;
    if (!c.characterId) { toast("บันทึกตัวละครเข้าคลังก่อน (หน้าตัวละคร) แล้วเลือกจากคลัง", "err"); return; }
    send("character.generateSheet", { id: c.characterId });
    toast("กำลังเจน character sheet ใน Flow — ดูที่ Log");
  },
  uploadSheet: () => toast("อัปโหลดภาพจะเปิดใช้เมื่อ bridge รับไฟล์ (milestone 4)", "err"),
  dropRef: () => toast("แนบภาพอ้างอิงจะเปิดใช้พร้อม Gemini (milestone 2)", "err"),
  briefPlan: () => {
    if (!S.brief) return;
    if (S.brief.projectId) { S.pendingBriefPrompt = true; send(MSG.CHAT_NEW, { projectId: S.brief.projectId, title: `แผน: ${S.brief.title || defaultTitle(S.brief)}` }); briefSave(true); }
    else { S.pendingBriefPrompt = true; send(MSG.PROJECT_CREATE, briefPayload(S.brief)); setTimeout(() => { if (S.brief?.projectId) send(MSG.CHAT_NEW, { projectId: S.brief.projectId, title: `แผน: ${S.brief.title || defaultTitle(S.brief)}` }); }, 300); }
  },
  newChat: (arg) => { const projectId = arg || (S.page === "project" ? S.projectId : null); if (projectId) S.pendingBriefPrompt = true; send(MSG.CHAT_NEW, { projectId: projectId || null }); },
  openChat: (arg) => { S.chatId = arg; if (S.page !== "chat" && S.page !== "project") S.page = "chat"; render(); remember(); },
  renameChat: () => { const m = S.state.chats.find((c) => c.conversationId === S.chatId); promptDialog({ title: "เปลี่ยนชื่อห้อง", value: m?.title || "" }, (v) => send(MSG.CHAT_RENAME, { conversationId: S.chatId, title: v })); },
  deleteChat: () => confirmDialog({ title: "ลบห้องนี้ออกจากรายการ?", body: "ลบเฉพาะ index ฝั่งเรา ห้องใน Gemini ยังอยู่", danger: true, okLabel: "ลบ", icon: "delete" }, () => { send(MSG.CHAT_DELETE, { conversationId: S.chatId }); S.chatId = null; }),
  sendChat: (arg, el) => { const ta = el.closest(".composer")?.querySelector("textarea"); submitComposer(ta?.dataset.composer || "chat", ta?.dataset.key); },
  stopChat: () => send(MSG.CHAT_STOP, { conversationId: S.chatId }),
  quickPrompt: (arg) => { const q = [...(S.state.quickPrompts || []), ...PLANNER_QUICK_PROMPTS].find((x) => x.id === arg); const ta = $("main").querySelector("textarea[data-composer]"); if (q && ta) { ta.value = q.text; ta.focus(); } },
  saveQuick: () => { const ta = $("main").querySelector("textarea[data-composer]"); const text = (ta?.value || "").trim(); if (!text) { toast("พิมพ์ข้อความในช่องก่อน แล้วค่อยบันทึกเป็นปุ่มลัด", "err"); return; } promptDialog({ title: "ชื่อปุ่มลัด", value: text.slice(0, 24) }, (label) => send(MSG.QUICK_PROMPT_ADD, { label, text })); },
  copyMsg: (arg) => { const m = (S.chatMessages[S.chatId] || []).find((x) => x.id === arg); if (m) { navigator.clipboard?.writeText(m.text); toast("คัดลอกแล้ว"); } },
  retryMsg: (arg) => { if (!S.chatId) return; send(MSG.CHAT_RETRY, { conversationId: S.chatId, messageId: arg }); S.pending[S.chatId] = { startedAt: Date.now() }; S.typing = S.chatId; render(); },
  viewFinal: () => { S.tlSelected = null; render(); setTimeout(() => { const v = document.querySelector(".preview video"); if (v) { v.currentTime = 0; v.play().catch(() => {}); } }, 60); },
  applyPlan: (arg) => { const m = (S.chatMessages[S.chatId] || []).find((x) => x.id === arg); const parsed = parsePlanFromText(m?.text || ""); if (!parsed.ok) { toast(parsed.error, "err"); return; } send(MSG.PLAN_APPLY, { projectId: S.projectId, plan: parsed.plan }); S.projView = "shots"; S.projectList = false; toast(`ใช้แผน ${parsed.plan.shots.length} ช็อตแล้ว`); },
  projectFromPlan: (arg) => { const m = (S.chatMessages[S.chatId] || []).find((x) => x.id === arg); const parsed = parsePlanFromText(m?.text || ""); if (!parsed.ok) { toast(parsed.error, "err"); return; } const pl = parsed.plan; const sec = pl.shots[0]?.sec || 8; S.pendingPlanProject = true; send(MSG.PROJECT_CREATE, { title: pl.logline.slice(0, 28) || "เรื่องจากแชท", kind: pl.kind, platform: "tiktok", aspect: "9:16", targetSeconds: pl.shots.reduce((s, x) => s + x.sec, 0), shotSeconds: sec, shotCount: pl.shots.length, characters: pl.characters, plan: pl, conversationId: S.chatId }); },
  projView: (arg) => { S.projectList = false; if (arg === "planner" || arg === "shots") go("project", { projView: arg }); else if (arg === "brief") { S.brief = briefFromProject(project()); go("brief", { briefStep: 1 }); } else if (arg === "output") { S.outputId = S.projectId; go("output"); } else go(arg); },
  deleteProject: (arg) => confirmDialog({ title: `ลบโปรเจกต์ "${project(arg)?.title}"?`, body: "ลบตาราง shot และแผนของโปรเจกต์นี้ ไฟล์ media ที่เจนแล้วยังอยู่ในโฟลเดอร์", danger: true, okLabel: "ลบ", icon: "delete" }, () => { send(MSG.PROJECT_DELETE, { projectId: arg }); if (S.projectId === arg) S.projectId = null; if (S.page === "output") { S.outputId = null; S.tlSelected = null; render(); remember(); } else { S.projectList = true; go(S.page === "project" ? "project" : "dashboard"); } }),
  selectShot: (arg) => { S.selectedShot = S.selectedShot === arg ? null : arg; render(); remember(); },
  addShot: () => send(MSG.SHOT_ADD, { projectId: S.projectId }),
  removeShot: () => { if (!S.selectedShot) return; send(MSG.SHOT_REMOVE, { projectId: S.projectId, shotId: S.selectedShot }); S.selectedShot = null; },
  moveShot: (arg) => S.selectedShot && send(MSG.SHOT_MOVE, { projectId: S.projectId, shotId: S.selectedShot, direction: arg }),
  geminiFixShot: () => { const s = project()?.shots.find((x) => x.id === S.selectedShot); if (!s) return; S.plannerDraft[S.projectId] = `แก้เฉพาะช็อต ${s.n} (${s.visual.slice(0, 40)}…) ให้ดีขึ้น โดยคงช็อตอื่นไว้ แล้วตอบเป็น JSON ตาม schema เดิม`; go("project", { projView: "planner" }); },
  showPrompts: () => { if (MOCK) { const p = project(); const s = p.shots.find((x) => x.id === S.selectedShot); S.modal = { kind: "prompts", data: { ...buildShotPrompts(p, s), model: resolveShotModel(p.videoFamily, s.sec) } }; render(); return; } send("shot.prompts", { projectId: S.projectId, shotId: S.selectedShot }); },
  regenShot: (arg) => confirmDialog({ title: "เจนช็อตนี้ใหม่?", body: "จะเสียเครดิตอีกครั้ง คลิปเดิมยังอยู่ในโฟลเดอร์", okLabel: "เจนใหม่", icon: "replay" }, () => send(MSG.QUEUE_RETRY_SHOT, { projectId: S.projectId || S.outputId, shotId: arg })),
  submitQueue: () => { const p = project(); const est = estimateCredits(p.shots, p.videoFamily); const noSheet = (p.characters || []).filter((c) => !(c.sheetUrl || S.state.characters.find((x) => x.id === c.characterId)?.sheetUrl)).length; confirmDialog({ title: `ส่ง "${p.title}" เข้าคิว?`, body: `${p.shots.length} ช็อต · ${est.free ? "ฟรี (โมเดลฟรี ไม่หักเครดิต)" : `วิดีโอ ${est.videos} เครดิต (ช็อต ${est.paidShots.join(", ")} ใช้ Omni Flash)`}${noSheet ? ` · จะสร้าง character sheet ก่อน ${noSheet} ตัว (ฟรี)` : ""}`, okLabel: "ส่งเข้าคิว", icon: "rocket_launch" }, () => { send(MSG.QUEUE_SUBMIT, { projectId: p.id }); go("queue"); }); },
  generateCharacters: () => { const p = project(); if (!p) return; const sheetOf = (c) => c.sheetUrl || S.state.characters.find((x) => x.id === c.characterId)?.sheetUrl; const missing = (p.characters || []).filter((c) => !sheetOf(c)).length; confirmDialog({ title: missing ? "สร้าง character sheet ใน Flow?" : "เจน sheet ใหม่ทุกตัว?", body: missing ? `${missing} ตัวที่ยังไม่มี sheet · ฟรี (NARWHAL) · ใช้ห้อง Flow ของโปรเจกต์นี้ · sheet จะถูกเก็บเข้าคลังและแนบทุกฉากตอนเจน` : `${(p.characters || []).length} ตัวจะถูกเจนใหม่ทับ sheet เดิม (ไฟล์เก่ายังอยู่ในโฟลเดอร์ characters/)`, okLabel: missing ? "สร้าง" : "เจนใหม่ทั้งหมด", icon: "auto_fix_high" }, () => { send("project.generateCharacters", { projectId: p.id, force: !missing }); toast("กำลังสร้างตัวละครใน Flow — ดูความคืบหน้าที่แถบตัวละคร/Log"); }); },
  runQueue: () => { const sel = document.querySelector('[data-act-change="concurrency"]'); send(MSG.QUEUE_RUN, sel ? { concurrency: Number(sel.value) } : {}); },
  stopQueue: () => confirmDialog({ title: "หยุดทุกงานทันที?", body: "abort ทุก lane รวมงานสร้างตัวละคร/ฉาก และเคลียร์สถานะที่ค้าง — ช็อตที่ Flow รับไปแล้วจะไม่ถูกส่งซ้ำ กด \"ทำต่อจากที่ค้าง\" ได้ภายหลัง", danger: true, okLabel: "Stop", icon: "stop" }, () => send(MSG.QUEUE_STOP)),
  cancelQueue: (arg) => send(MSG.QUEUE_CANCEL, { projectId: arg }),
  retryShot: (arg) => { const [projectId, shotId] = arg.split(":"); send(MSG.QUEUE_RETRY_SHOT, { projectId, shotId }); },
  resumeShot: (arg) => { const [projectId, shotId] = arg.split(":"); send(MSG.QUEUE_RESUME_SHOT, { projectId, shotId }); toast("Resume: เจนช็อตนี้ใหม่แล้วทำช็อตถัดไปต่อ"); },
  regenLocation: (arg) => { const p = project(); const l = p && projectLocations(p).find((x) => x.key === arg); if (!l) return; const run = () => { send("project.generateLocations", { projectId: p.id, keys: [arg], force: true }); toast(`กำลังเจนภาพฉาก "${l.name}" ใน Flow`); }; if (l.url) confirmDialog({ title: `เจนภาพฉาก "${l.name}" ใหม่?`, body: "ภาพเดิมจะถูกแทนที่ (ไฟล์เก่ายังอยู่ในโฟลเดอร์ locations/) · ช็อตที่เจนไปแล้วไม่เปลี่ยน ต้องกดเจนใหม่เอง", okLabel: "เจนใหม่", icon: "replay" }, run); else run(); },
  generateLocations: () => { const p = project(); if (!p) return; const locs = projectLocations(p); const missing = locs.filter((l) => !l.url); confirmDialog({ title: missing.length ? "สร้างภาพฉากอ้างอิงใน Flow?" : "เจนภาพฉากใหม่ทั้งหมด?", body: missing.length ? `${missing.length} สถานที่ที่ยังไม่มีภาพ (${missing.map((l) => l.name).join(", ")}) · ฟรี (NARWHAL) · ใช้ห้อง Flow ของโปรเจกต์นี้ · สถานที่ที่มีภาพแล้วไม่ถูกแตะ` : `${locs.length} สถานที่จะถูกเจนใหม่ทับของเดิม (ไฟล์เก่ายังอยู่ในโฟลเดอร์)`, okLabel: missing.length ? `สร้าง ${missing.length} ฉาก` : "เจนใหม่ทั้งหมด", icon: "auto_fix_high" }, () => { send("project.generateLocations", missing.length ? { projectId: p.id, keys: missing.map((l) => l.key), force: false } : { projectId: p.id, keys: locs.map((l) => l.key), force: true }); toast(missing.length ? `กำลังสร้างฉาก ${missing.length} แห่งใน Flow` : "กำลังเจนฉากใหม่ทั้งหมดใน Flow"); }); },
  regenCharacter: (arg) => { const p = project(); const c = p && (p.characters || []).find((x) => x.name === arg); if (!c) return; const has = c.sheetUrl || S.state.characters.find((x) => x.id === c.characterId)?.sheetUrl; const run = () => { send("project.generateCharacters", { projectId: p.id, names: [arg], force: true }); toast(`กำลังเจน sheet "${arg}" ใน Flow`); }; if (has) confirmDialog({ title: `เจน sheet "${arg}" ใหม่?`, body: "sheet ใหม่จะแทนที่ในคลังตัวละครและโปรเจกต์นี้ · ช็อตที่เจนไปแล้วไม่เปลี่ยน ต้องกดเจนใหม่เอง", okLabel: "เจนใหม่", icon: "replay" }, run); else run(); },
  stopProject: (arg) => { const p = project(); if (!p) return; const scope = arg || "all"; send("project.stop", { projectId: p.id, scope }); toast(scope === "chars" ? "หยุดงานตัวละครแล้ว (ฉาก/คิวทำต่อ)" : scope === "locs" ? "หยุดงานฉากแล้ว (ตัวละคร/คิวทำต่อ)" : scope === "queue" ? "หยุดคิวของโปรเจกต์นี้แล้ว" : "หยุดงานของโปรเจกต์นี้แล้ว", "warn"); },
  stopItem: (arg) => { const p = project(); if (!p || !arg) return; send("project.stop", { projectId: p.id, key: arg }); toast(`หยุดเฉพาะ ${arg.split(":").slice(1).join(":")} — ชิ้นอื่นทำต่อ`, "warn"); },
  resumeProject: (arg) => { const sel = document.querySelector('[data-act-change="concurrency"]'); send(MSG.QUEUE_RUN, { projectId: arg, ...(sel ? { concurrency: Number(sel.value) } : {}) }); toast("เจนต่อจากช็อตที่ยังไม่เสร็จ (ช็อตที่เจนแล้วถูกข้าม)"); go("queue"); },
  editShotFromQueue: (arg) => { const [projectId, shotId] = arg.split(":"); S.projectId = projectId; S.selectedShot = shotId; go("project", { projView: "shots" }); },
  tlSelect: (arg) => { S.tlSelected = arg || null; render(); },
  openOutput: (arg) => { S.outputId = arg; S.tlSelected = null; go("output"); },
  closeOutput: () => { S.outputId = null; S.tlSelected = null; render(); remember(); },
  assemble: () => { const a = S.assemble[S.outputId] || {}; send(MSG.ASSEMBLE_RUN, { projectId: S.outputId, method: a.method, musicName: a.musicName, musicVolume: a.volume, exports: a.exports }); toast("กำลังประกอบ — ดูสถานะที่แถบด้านบน/Log"); },
  openFolder: (arg) => send("project.openFolder", { projectId: arg || S.outputId }),
  uploadMusic: () => {
    const input = document.createElement("input"); input.type = "file"; input.accept = ".mp3,.m4a,.aac,.wav,.ogg,audio/*";
    input.onchange = async () => { const f = input.files[0]; if (!f) return; if (f.size > 60 * 1024 * 1024) { toast("ไฟล์ใหญ่เกิน 60 MB", "err"); return; } toast(`กำลังอัปโหลด ${f.name}…`); const r = await fetch(`/api/music?name=${encodeURIComponent(f.name)}`, { method: "PUT", body: f }).then((x) => x.json()).catch(() => null); if (r?.ok) { (S.assemble[S.outputId] ||= {}).musicName = r.data.name; toast(`เพิ่มเพลง ${r.data.name} แล้ว`); } else toast(r?.error || "อัปโหลดไม่สำเร็จ", "err"); };
    input.click();
  },
  deleteMusic: (arg) => confirmDialog({ title: `ลบเพลง ${arg}?`, danger: true, okLabel: "ลบ", icon: "delete" }, () => { send("music.delete", { name: arg }); const a = S.assemble[S.outputId]; if (a && a.musicName === arg) a.musicName = ""; }),
  exportFinal: () => toast("ยังไม่มี final ให้ export", "err"),
  lightbox: (arg) => { S.lightbox = arg; renderOverlay(); },
  closeLightbox: () => { S.lightbox = null; renderOverlay(); },
  settingsTab: (arg) => { S.settingsTab = arg; render(); remember(); },
  editCharacter: (arg) => { const c = arg ? S.state.characters.find((x) => x.id === arg) : {}; S.modal = { kind: "character", data: { ...(c || {}) } }; render(); },
  saveCharacter: () => { const d = S.modal?.data || {}; send(MSG.CHARACTER_SAVE, { id: d.id, name: $("chName").value, look: $("chLook").value, size: $("chSize").value, palette: $("chPalette").value, style: $("chStyle").value, voice: $("chVoice").value }); if (MOCK) { S.modal = null; render(); } },
  deleteCharacter: (arg) => { send(MSG.CHARACTER_DELETE, { id: arg }); S.modal = null; render(); },
  genSheetModal: () => {
    const d = S.modal?.data || {};
    if (!S.state.extension?.connected) { toast("ต้องเชื่อม Extension ก่อน", "err"); return; }
    if (!d.id) { toast("บันทึกตัวละครก่อน แล้วค่อยเจน sheet", "err"); return; }
    send(MSG.CHARACTER_SAVE, { id: d.id, name: $("chName").value, look: $("chLook").value, size: $("chSize").value, palette: $("chPalette").value, style: $("chStyle").value, voice: $("chVoice").value });
    send("character.generateSheet", { id: d.id });
    S.modal = null; render();
    toast("กำลังเจน character sheet ใน Flow (~40 วิ) — ดูที่ Log");
  },
  uploadSheetModal: () => toast("อัปโหลดจะเปิดใช้เมื่อ bridge รับไฟล์ (milestone 4)", "err"),
  attach: (arg, el) => {
    const ta = el.closest(".composer")?.querySelector("textarea"); const key = ta?.dataset.key; if (!key) return;
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/png,image/jpeg,image/webp"; input.multiple = true;
    input.onchange = () => { for (const f of [...input.files].slice(0, 4)) { if (f.size > 20 * 1024 * 1024) { toast(`${f.name} ใหญ่เกิน 20 MB`, "err"); continue; } const r = new FileReader(); r.onload = () => { (S.attachments[key] ||= []).push({ name: f.name, mime: f.type, dataUrl: r.result }); render(); }; r.readAsDataURL(f); } };
    input.click();
  },
  removeAttachment: (arg, el) => { const ta = el.closest(".composer-wrap")?.querySelector("textarea"); const key = ta?.dataset.key; if (key) { (S.attachments[key] || []).splice(Number(arg), 1); render(); } },
  refreshProviders: () => { send(MSG.PROVIDER_REFRESH); toast("กำลังเช็คสถานะ…"); },
  connectAll: () => { S.openPill = null; send(MSG.PROVIDER_CONNECT_ALL, { activate: true }); toast("กำลังเปิด labs.google/fx · flow.google.com · gemini.google.com/app แล้วตรวจสถานะ… (~10 วิ)"); },
  closeModal: () => { S.modal = null; renderOverlay(); },
  // สไตล์ภาพยนตร์ที่ผู้ใช้เพิ่มเอง — target: "project" (ตาราง Shot) หรือ "brief" (หน้าสร้างเรื่อง)
  openCustomStyle: (arg) => { S.modal = { kind: "customStyle", target: arg || "project", data: { name: "", render: "" } }; render(); },
  editCustomStyle: (arg) => { const c = (S.state.settings?.customStyles || []).find((x) => x.name === arg); if (!c) return; S.modal = { ...S.modal, data: { name: c.name, render: c.render || "" } }; renderOverlay(); },
  deleteCustomStyle: (arg) => { const list = (S.state.settings?.customStyles || []).filter((x) => x.name !== arg); send(MSG.SETTINGS_UPDATE, { customStyles: list }); if (S.modal?.data?.name === arg) S.modal.data = { name: "", render: "" }; toast(`ลบสไตล์ "${arg}" แล้ว`); },
  saveCustomStyle: () => {
    const name = $("csName")?.value?.trim() || ""; const render = $("csRender")?.value?.trim() || "";
    if (!name) { toast("ใส่ชื่อสไตล์ก่อน", "err"); return; }
    if (IMAGE_STYLES.includes(name)) { toast("ชื่อนี้เป็นสไตล์มาตรฐานอยู่แล้ว — เลือกจากรายการได้เลย", "err"); return; }
    const list = [...(S.state.settings?.customStyles || []).filter((x) => x.name !== name), { name, render }];
    const target = S.modal?.target || "project"; S.modal = null;
    send(MSG.SETTINGS_UPDATE, { customStyles: list });
    if (target === "brief" && S.brief) { S.brief.imageStyle = name; briefSave(); } else if (S.projectId) send(MSG.PROJECT_UPDATE, { projectId: S.projectId, imageStyle: name });
    registerCustomStyles(list); render(); toast(`เพิ่มสไตล์ "${name}" แล้ว`);
  },
  confirmModal: () => { const m = S.modal; S.modal = null; if (m?.kind === "prompt") { const v = $("modalInput")?.value?.trim(); renderOverlay(); if (v) m.onOk?.(v); } else { renderOverlay(); m?.onOk?.(); } },
  copyText: () => { const d = S.modal?.data; if (d) { navigator.clipboard?.writeText(`${d.imagePrompt}\n\n---\n\n${d.videoPrompt}`); toast("คัดลอกแล้ว"); } },
};

document.addEventListener("click", (e) => {
  if (e.target.closest("a[data-stop-nav]")) { e.stopPropagation(); return; }
  if (e.target.closest("[data-stop]") && e.target.closest(".modal-backdrop") && !e.target.closest("[data-act]")) return;
  const el = e.target.closest("[data-act]");
  if (!el) { if (S.openPill && !e.target.closest(".pills")) { S.openPill = null; renderHeader(); } return; }
  if (el.closest(".modal-backdrop") && el.dataset.act === "closeModal" && el.classList.contains("modal-backdrop") === false && e.target !== el && el.classList.contains("modal-backdrop")) return;
  if (el.classList.contains("modal-backdrop") && e.target !== el) return;
  if (el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el.dataset.arg, el);
});

// เปลี่ยนค่า: Brief bindings, shot fields, settings, local binds
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.bind && S.brief) { setPath(S.brief, el.dataset.bind, el.type === "number" ? Number(el.value) : el.value); if (el.dataset.bind === "videoFamily") S.brief.lengthChoice = "8"; briefSave(); render(); return; }
  if (el.dataset.shotField === "sec") { el.blur(); send(MSG.SHOT_UPDATE, { projectId: S.projectId, shotId: el.dataset.arg, sec: Number(el.value) }); return; }
  if (el.dataset.shotField === "speaker") { send(MSG.SHOT_UPDATE, { projectId: S.projectId, shotId: el.dataset.arg, speaker: el.value }); return; }
  if (el.dataset.setting) { send(MSG.SETTINGS_UPDATE, { [el.dataset.setting]: el.type === "number" ? Number(el.value) : el.value }); return; }
  if (el.dataset.actChange === "videoFamily") { el.blur(); send(MSG.PROJECT_UPDATE, { projectId: S.projectId, videoFamily: el.value }); return; } // blur: select ที่โฟกัสอยู่จะบล็อกการวาดใหม่จนกว่าจะคลิกที่อื่น
  if (el.dataset.actChange === "imageStyle") { el.blur(); if (el.value === "__custom__") { actions.openCustomStyle("project"); return; } send(MSG.PROJECT_UPDATE, { projectId: S.projectId, imageStyle: el.value }); return; }
  if (el.dataset.actChange === "smoothScenes") { send(MSG.PROJECT_UPDATE, { projectId: S.projectId, smoothScenes: el.checked }); return; }
  if (el.dataset.actChange === "concurrency") { send(MSG.SETTINGS_UPDATE, { concurrency: Number(el.value) }); return; }
  if (el.dataset.asm) { remember(); const a = S.assemble[S.outputId] ||= { method: "auto", musicName: "", volume: 0.18, exports: ["9:16"] }; if (el.dataset.asm === "method") a.method = el.value; else if (el.dataset.asm === "musicName") a.musicName = el.value; else if (el.dataset.asm === "volume") a.volume = Number(el.value); else if (el.dataset.asm === "exp916" || el.dataset.asm === "exp169") { const asp = el.dataset.asm === "exp916" ? "9:16" : "16:9"; a.exports = a.exports.filter((x) => x !== asp); if (el.checked) a.exports.push(asp); if (!a.exports.length) a.exports = [asp]; } render(); return; }
  if (el.dataset.bindLocal) { S[el.dataset.bindLocal] = el.value || null; if (el.dataset.bindLocal === "chatId" && el.value) send(MSG.CHAT_OPEN, { conversationId: el.value }); render(); }
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.dataset.bindLocal === "roomFilter" || el.dataset.bindLocal === "charFilter") { S[el.dataset.bindLocal] = el.value; clearTimeout(S.filterTimer); S.filterTimer = setTimeout(render, 200); }
  if (el.hasAttribute("data-bind-log")) { S.log.filter = el.value; clearTimeout(S.logTimer); S.logTimer = setTimeout(renderLogDock, 200); }
  if (el.dataset.composer) { el.style.height = "auto"; el.style.height = `${Math.min(120, el.scrollHeight)}px`; if (el.dataset.composer === "planner") S.plannerDraft[el.dataset.key] = el.value; else S.chatDraft[el.dataset.key] = el.value; remember(); }
  if (el.dataset.shotField === "dialogue") { const words = countWords(el.textContent); const s = project()?.shots.find((x) => x.id === el.dataset.arg); const lim = dialogueLimits(s?.sec || 8); const c = el.parentElement.querySelector(".counter"); if (c) { const blockW = words > lim.block, near = words > lim.warn; c.style.setProperty("--c", blockW ? "var(--err)" : near ? "var(--warn)" : "var(--muted)"); c.textContent = words === 0 ? "ไม่มีบทพูด" : `${words}/${lim.warn} คำ${blockW ? " · บล็อกส่งคิว" : near ? " · เกิน" : ""}`; el.classList.toggle("err", blockW); } }
});
document.addEventListener("focusout", (e) => {
  const el = e.target;
  if (el.dataset?.shotField && el.isContentEditable) { const s = project()?.shots.find((x) => x.id === el.dataset.arg); const value = el.textContent.trim(); if (s && (s[el.dataset.shotField] || "") !== value) send(MSG.SHOT_UPDATE, { projectId: S.projectId, shotId: el.dataset.arg, [el.dataset.shotField]: value }); }
});
document.addEventListener("keydown", (e) => {
  const el = e.target;
  if (el.dataset?.composer && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitComposer(el.dataset.composer, el.dataset.key); return; }
  if (el.id === "modalInput" && e.key === "Enter") { actions.confirmModal(); return; }
  if (e.key === "Escape") { if (S.lightbox) actions.closeLightbox(); else if (S.modal) actions.closeModal(); else if (S.openPill) actions.closePill(); }
  if (el.isContentEditable && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); el.blur(); }
});
function setPath(obj, pathStr, value) { const parts = pathStr.split("."); let cur = obj; for (let i = 0; i < parts.length - 1; i += 1) cur = cur[parts[i]]; cur[parts.at(-1)] = value; }

// ---------------------------------------------------------------- boot
render();
connect();
