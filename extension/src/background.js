// BMKODE STORY — MV3 service worker
// หน้าที่: หา bridge → ต่อ WS → รับ ext.command → สั่งแท็บ Gemini/Flow จริง → ส่งผลกลับ
// ไม่เก็บ token/cookie ใน storage; ไม่มี fetch ไปหา provider จากที่นี่นอกจากผ่านแท็บจริง
import { MSG, ACTION, CAPABILITIES, JOB_ID_RE, MAX_FRAME_BYTES, envelope } from "./lib/protocol.js";
import { discoverBridge, ReconnectingWS } from "./lib/ws-client.js";

const VERSION = chrome.runtime.getManifest().version;
const GEMINI_URL = "https://gemini.google.com/app";
const FLOW_URL = "https://flow.google.com/";
// 17/9/2569: เปิด flow.google.com ตรง ๆ session ไม่ติด — ต้องเข้า labs.google/fx ก่อนแล้วให้มัน redirect ไป flow.google.com เอง (session cookie อยู่ที่ labs.google)
const FLOW_ENTRY_URL = "https://labs.google/fx";
const CONTENT_PING = "__bmk_ping";
const state = { bridgePort: null, connected: false, lastError: "", incompatible: false, lastCommandAt: null, geminiTabId: null };
let ws = null;
let reconnectTimer = null;
const jobs = new Map(); // jobId -> { tabId } สำหรับ abort

// ---------------------------------------------------------------- identity
async function installId() {
  const stored = await chrome.storage.local.get("installId");
  if (typeof stored.installId === "string" && /^[A-Za-z0-9-]{16,128}$/.test(stored.installId)) return stored.installId;
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ installId: id });
  return id;
}

async function saveStatus() {
  await chrome.storage.local.set({ status: { ...state, at: Date.now() } });
}

// ---------------------------------------------------------------- bridge link
async function connectBridge() {
  if (ws?.open) return;
  state.lastAttemptAt = Date.now();
  if (ws && !ws.open) { try { ws.close(); } catch { /* ignore */ } ws = null; }
  clearTimeout(reconnectTimer);
  const stored = await chrome.storage.local.get("bridgePort");
  const found = await discoverBridge(VERSION, stored.bridgePort || null);
  if (!found) { state.connected = false; state.lastError = "ไม่พบ bridge (npm start แล้วหรือยัง?)"; await saveStatus(); scheduleReconnect(5000); return; }
  if (found.incompatible) {
    state.connected = false; state.incompatible = true;
    state.lastError = `version ไม่ตรง: extension ${VERSION} แต่ bridge รับ ${found.payload.extensionVersionMinimum}–${found.payload.extensionVersion}`;
    await saveStatus(); scheduleReconnect(10000); return;
  }
  state.incompatible = false;
  state.bridgePort = found.port;
  await chrome.storage.local.set({ bridgePort: found.port });
  ws = new ReconnectingWS({
    url: `ws://127.0.0.1:${found.port}/ws/extension`,
    onOpen: async () => {
      state.connected = true; state.lastError = "";
      ws.send(envelope(MSG.EXT_HELLO, { installId: await installId(), version: VERSION, protocolVersion: 1, capabilities: CAPABILITIES, profile: await profileLabel() }));
      await saveStatus();
    },
    onMessage: (raw) => { void handleFrame(raw); },
    onClose: async () => { state.connected = false; await saveStatus(); scheduleReconnect(2000); },
  });
  ws.connect();
}

function scheduleReconnect(ms) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(tryConnect, ms);
}

async function profileLabel() {
  try { const info = await chrome.identity?.getProfileUserInfo?.(); return info?.email ? info.email.replace(/(.{2}).+(@.*)/, "$1…$2") : ""; } catch { return ""; }
}

function reply(type, jobId, data) {
  ws?.send(envelope(type, { jobId, ...data }, jobId));
}

async function handleFrame(raw) {
  if (typeof raw !== "string" || raw.length > MAX_FRAME_BYTES) return;
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (msg?.type === MSG.EXT_PING) { ws?.send(envelope(MSG.EXT_PONG, { at: Date.now() })); return; }
  if (msg?.type !== MSG.COMMAND) return;
  const jobId = String(msg.data?.jobId || msg.id || "");
  const action = String(msg.data?.action || "");
  if (!JOB_ID_RE.test(jobId)) return;
  if (!CAPABILITIES.includes(action)) { reply(MSG.EXT_ERROR, jobId, { error: `action ไม่อยู่ใน allowlist: ${action}` }); return; }
  state.lastCommandAt = Date.now();
  try {
    const result = await runCommand(action, msg.data || {}, jobId);
    reply(MSG.EXT_RESULT, jobId, { result });
  } catch (error) {
    // ต้องบอกเหตุจริง — catch เงียบ ๆ ซ่อนบั๊กเป็นวัน (ref1 §9.4)
    reply(MSG.EXT_ERROR, jobId, { error: error?.message || String(error), code: error?.code || "" });
  }
}

// ---------------------------------------------------------------- commands
async function runCommand(action, data, jobId) {
  switch (action) {
    case ACTION.PING: return { pong: Date.now(), version: VERSION };
    case ACTION.STATUS: return { gemini: await geminiStatus().catch((e) => ({ tabReady: false, error: e.message })), flow: await flowStatus() };
    case ACTION.GEMINI_STATUS: return geminiStatus();
    case ACTION.GEMINI_ENSURE_TAB: return { tabId: (await ensureGeminiTab(true)).id };
    case ACTION.GEMINI_GENERATE: return geminiGenerate(data, jobId);
    case ACTION.GEMINI_ABORT: {
      const target = jobs.get(String(data.targetJobId || ""));
      if (!target) return { aborted: false };
      await sendToTab(target.tabId, { type: "gemini.abort", jobId: data.targetJobId });
      return { aborted: true };
    }
    case ACTION.GEMINI_UPLOAD: {
      const tab = await ensureGeminiTab();
      return sendToTab(tab.id, { type: "gemini.upload", jobId, name: data.name, mime: data.mime, dataUrl: data.dataUrl }, 120_000);
    }
    case ACTION.FLOW_STATUS: return flowStatus();
    case ACTION.FLOW_ENSURE_TAB: { const r = await ensureFlowTab({ projectId: data.projectId || "", activate: data.activate !== false }); return r; }
    case ACTION.FLOW_HARVEST_COOKIES: return harvestFlowCookies();
    case ACTION.FLOW_MINT_CAPTCHA: return mintCaptcha(data);
    case ACTION.FLOW_REFRESH_CAPTCHA: return refreshCaptcha(data);
    case ACTION.FLOW_VIDEO_SUBMIT: return flowVideoSubmit(data);
    case ACTION.FLOW_IMAGE_UPLOAD: return flowImageUpload(data);
    case ACTION.FLOW_IMAGE_GENERATE: return flowImageGenerate(data);
    case ACTION.FLOW_PROJECT_CREATE: { const t = await ensureFlowTab({}); return sendToFlowTab(t.tabId, { type: "flow.project.create", title: data.title || "" }, 60_000); }
    case ACTION.FLOW_VIDEO_POLL: { const t = await ensureFlowTab({ projectId: data.projectId || "" }); return sendToFlowTab(t.tabId, { type: "flow.video.poll", mediaIds: data.mediaIds || [] }, 40_000); }
    case ACTION.FLOW_MEDIA_URL: { const t = await ensureFlowTab({ projectId: data.projectId || "" }); return sendToFlowTab(t.tabId, { type: "flow.media.url", mediaId: data.mediaId }, 40_000); }
    case ACTION.PROVIDER_OPEN_ALL: return openAllProviders(data);
    default: throw new Error(`ไม่รองรับ ${action}`);
  }
}

// ---------------------------------------------------------------- tabs
function isGeminiUrl(url) {
  const value = String(url || "");
  if (value.includes("accounts.google.com")) return false;
  return value.startsWith("https://gemini.google.com/");
}

async function findTab(match) {
  const tabs = await chrome.tabs.query({});
  const hits = tabs.filter((t) => Number.isInteger(t.id) && typeof t.url === "string" && match(t.url));
  hits.sort((l, r) => Number(r.lastAccessed || 0) - Number(l.lastAccessed || 0));
  return hits[0] || null;
}

function waitForTabComplete(tabId, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => { chrome.tabs.onUpdated.removeListener(listener); reject(new Error("แท็บโหลดไม่เสร็จใน 30 วิ")); }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === "complete") { clearTimeout(deadline); chrome.tabs.onUpdated.removeListener(listener); resolve(); }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => { if (t.status === "complete") { clearTimeout(deadline); chrome.tabs.onUpdated.removeListener(listener); resolve(); } }).catch(() => {});
  });
}

// แท็บอาจถูก memory saver ทิ้ง (URL ถูกแต่หน้าตาย — ref1 §5.2): ตรวจ 2 สัญญาณ
async function reviveIfDead(tabId) {
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return false; }
  let dead = tab.discarded === true || tab.frozen === true;
  if (!dead) {
    try {
      const [probe] = await chrome.scripting.executeScript({ target: { tabId }, func: () => document.readyState });
      dead = probe?.result !== "interactive" && probe?.result !== "complete";
    } catch { dead = true; }
  }
  if (!dead) return false;
  await chrome.tabs.reload(tabId, { bypassCache: true }).catch(() => {});
  await waitForTabComplete(tabId, 45_000);
  return true;
}

// แยก promise ตาม URL: Gemini/Flow ที่เปิดพร้อมกันต้องไม่รับ tab ของอีก provider
const tabCreating = new Map();
async function ensureTab(url, match, activate = false) {
  const existing = await findTab(match);
  if (existing) { await reviveIfDead(existing.id); if (activate) await chrome.tabs.update(existing.id, { active: true }).catch(() => {}); return existing; }
  let creating = tabCreating.get(url);
  if (!creating) {
    creating = (async () => {
      const tab = await chrome.tabs.create({ url, active: activate });
      await waitForTabComplete(tab.id);
      await new Promise((r) => setTimeout(r, 1500));
      return tab;
    })().finally(() => { tabCreating.delete(url); });
    tabCreating.set(url, creating);
  }
  return creating;
}

async function ensureGeminiTab(activate = false) {
  const tab = await ensureTab(GEMINI_URL, isGeminiUrl, activate);
  state.geminiTabId = tab.id;
  return tab;
}

// ส่งข้อความให้ content script; ถ้าไม่ตอบ (แท็บเปิดค้างก่อนโหลด extension) ฉีดสคริปต์แล้วลองใหม่
async function sendToTab(tabId, message, timeoutMs = 30_000) {
  const attempt = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("content script ไม่ตอบใน " + Math.round(timeoutMs / 1000) + " วิ")), timeoutMs);
    chrome.tabs.sendMessage(tabId, message, (response) => {
      clearTimeout(timer);
      if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
      if (response?.error) { const e = new Error(response.error); e.code = response.code; reject(e); return; }
      resolve(response?.result);
    });
  });
  try {
    await new Promise((resolve, reject) => chrome.tabs.sendMessage(tabId, { type: CONTENT_PING }, (r) => chrome.runtime.lastError || !r?.ok ? reject(new Error("no content script")) : resolve()));
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["src/content/gemini.js"] });
    await new Promise((r) => setTimeout(r, 300));
  }
  return attempt();
}

// ---------------------------------------------------------------- gemini
async function geminiStatus() {
  const tab = await findTab(isGeminiUrl);
  if (!tab) return { tabReady: false, signedIn: false, limited: false, reason: "ไม่มีแท็บ gemini.google.com" };
  await reviveIfDead(tab.id);
  const info = await sendToTab(tab.id, { type: "gemini.status" }, 20_000);
  state.geminiTabId = tab.id;
  return { tabReady: true, tabId: tab.id, ...info };
}

async function geminiGenerate(data, jobId) {
  const tab = await ensureGeminiTab();
  jobs.set(jobId, { tabId: tab.id });
  try {
    // content script stream ผ่าน port แยก เพื่อให้ส่ง progress ได้หลายครั้ง
    return await new Promise((resolve, reject) => {
      const port = chrome.tabs.connect(tab.id, { name: `gemini:${jobId}` });
      const timer = setTimeout(() => { try { port.disconnect(); } catch { /* ignore */ } reject(new Error("Gemini ไม่ตอบใน 180 วิ")); }, 180_000);
      port.onMessage.addListener((m) => {
        if (m.type === "progress") reply(MSG.EXT_PROGRESS, jobId, { text: m.text, cid: m.cid, rid: m.rid, rcid: m.rcid });
        else if (m.type === "result") { clearTimeout(timer); resolve(m.result); }
        else if (m.type === "error") { clearTimeout(timer); const e = new Error(m.error); e.code = m.code; reject(e); }
      });
      port.onDisconnect.addListener(() => { clearTimeout(timer); reject(new Error(chrome.runtime.lastError?.message || "port ถูกปิดก่อนได้ผล")); });
      port.postMessage({ type: "gemini.generate", jobId, prompt: data.prompt, cid: data.cid || "", rid: data.rid || "", rcid: data.rcid || "", attachments: data.attachments || [], lang: data.lang || "th" });
    });
  } finally {
    jobs.delete(jobId);
  }
}

// ---------------------------------------------------------------- flow
// กติกาจาก ref1 (วัดจริง): grecaptcha มีเฉพาะหน้า /project/<id>; หน้า / และ /about ไม่มี · retry ด้วยการรอ ไม่ reload ·
// mint พร้อมกันได้ ล็อกเฉพาะ refreshCaptcha (มัน navigate แท็บที่ใช้ร่วมกัน) · ห้าม navigate แท็บต่อ job
const RECAPTCHA_SITE_KEY = "6LdsFiUsAAAAAIjVDZcuLhaHiDn5nnHVXVRQGeMV";
const FLOW_TAB_WARMUP_MS = 15_000;
const SESSION_COOKIE = /^(?:(?:__Secure-|__Host-)?(?:next-auth|authjs)\.session-token)(?:\.\d+)?$/;
const GOOGLE_SSO_COOKIES = new Set(["SID", "HSID", "SSID", "APISID", "SAPISID", "LSID", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "__Secure-1PSIDTS", "__Secure-3PSIDTS", "NID"]);
let flowTabId = null;
let refreshChain = Promise.resolve();

function isFlowTabUrl(url) {
  const value = String(url || "");
  if (value.includes("accounts.google.com")) return false;
  return value.startsWith("https://flow.google.com/") || value.includes("labs.google/fx");
}
function isFlowAuthUrl(url) {
  return String(url || "").startsWith("https://labs.google/fx");
}
// หน้า labs ใช้ล็อกอิน/ต่ออายุ session แต่ grecaptcha/WIZ_global_data/batchexecute อยู่ที่แอป Flow เท่านั้น
function isFlowAppUrl(url) {
  return String(url || "").startsWith("https://flow.google.com/");
}
function isFlowMarketingUrl(url) {
  try { const u = new URL(String(url || "")); return u.hostname === "flow.google.com" && u.pathname.startsWith("/about"); } catch { return false; }
}
function isOnAnyFlowProject(url) {
  try { const u = new URL(String(url || "")); return /^\/project\/[A-Za-z0-9_-]+/.test(u.pathname) || /\/fx\/tools\/flow\/project\//.test(u.pathname); } catch { return false; }
}
function flowProjectUrl(projectId) {
  return projectId ? `https://flow.google.com/project/${encodeURIComponent(projectId)}` : FLOW_URL;
}

async function hasFlowSessionCookie() {
  const rows = (await Promise.all(["labs.google", "flow.google.com"].map((domain) => chrome.cookies.getAll({ domain }).catch(() => [])))).flat();
  return rows.some((c) => c.value && SESSION_COOKIE.test(c.name));
}

// GenClip logic: ขอ session ที่ labs ก่อน ถ้ายังไม่มีให้เปิดแท็บนั้นขึ้นมาและหยุดก่อนเปิด Flow
async function ensureFlowAuthSession({ activateOnMissing = true } = {}) {
  if (await hasFlowSessionCookie()) return { authenticated: true, tabId: null };
  let tab = await findTab(isFlowAuthUrl);
  if (!tab) {
    tab = await chrome.tabs.create({ url: FLOW_ENTRY_URL, active: activateOnMissing });
    await waitForTabComplete(tab.id, 30_000).catch(() => {});
  } else {
    await reviveIfDead(tab.id);
  }
  // หน้าอาจเพิ่งออก session cookie หลังโหลด จึงรอสั้น ๆ แล้วตรวจใหม่
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (await hasFlowSessionCookie()) return { authenticated: true, tabId: tab.id };
    await new Promise((r) => setTimeout(r, 700));
  }
  if (activateOnMissing) {
    await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (Number.isInteger(current?.windowId)) await chrome.windows.update(current.windowId, { focused: true }).catch(() => {});
  }
  throw Object.assign(new Error("ยังไม่ได้ล็อกอิน Google Labs — กรุณาล็อกอินที่ https://labs.google/fx แล้วกดเชื่อมต่ออีกครั้ง"), { code: "FLOW_SIGNED_OUT" });
}

// park แท็บบนหน้า project เฉพาะเมื่อยังไม่ได้อยู่บนหน้า project ใด ๆ (token ผูกกับ site key+action+domain ไม่ใช่ห้อง)
async function parkOnProject(tabId, projectId, exact = false) {
  const tab = await chrome.tabs.get(tabId);
  // exact = ต้องอยู่หน้าโปรเจกต์ "ห้องนี้" จริง ๆ (ใช้ตอน mint reCAPTCHA ให้ context ตรงกับ projectId ที่ส่ง API เหมือนคนกดในห้องนั้น)
  if (exact && projectId && !String(tab.url || "").includes(`/project/${projectId}`)) {
    await chrome.tabs.update(tabId, { url: flowProjectUrl(projectId) });
    await waitForTabComplete(tabId, 45_000);
    await new Promise((r) => setTimeout(r, FLOW_TAB_WARMUP_MS));
    return true;
  }
  if (isFlowMarketingUrl(tab.url)) {
    await chrome.tabs.update(tabId, { url: flowProjectUrl(projectId) });
    await waitForTabComplete(tabId, 45_000);
    await new Promise((r) => setTimeout(r, FLOW_TAB_WARMUP_MS));
    return true;
  }
  if (isOnAnyFlowProject(tab.url) || !projectId) return false;
  await chrome.tabs.update(tabId, { url: flowProjectUrl(projectId) });
  await waitForTabComplete(tabId, 45_000);
  await new Promise((r) => setTimeout(r, FLOW_TAB_WARMUP_MS));
  return true;
}

// รอให้แท็บที่เปิดจาก labs.google/fx เด้งมาอยู่ที่ flow.google.com (ถ้าไม่เด้งใน timeout ก็ปล่อยให้ parkOnProject พาไปเอง)
async function waitForRedirectToFlow(tabId, timeoutMs = 45_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return false;
    if (String(t.url || "").startsWith("https://flow.google.com/") && t.status === "complete") return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function ensureFlowTab({ projectId = "", activate = false, exact = false } = {}) {
  await ensureFlowAuthSession({ activateOnMissing: true });
  let tab = null;
  // ห้ามรับ labs.google ในทุกเส้นทางที่กำลังจะ mint หรือยิง RPC
  if (Number.isInteger(flowTabId)) { try { const t = await chrome.tabs.get(flowTabId); if (isFlowAppUrl(t.url)) tab = t; } catch { flowTabId = null; } }
  if (!tab) tab = await findTab(isFlowAppUrl);
  let created = false;
  if (!tab) {
    tab = await ensureTab(flowProjectUrl(projectId), isFlowAppUrl, activate);
    created = true;
    await new Promise((r) => setTimeout(r, FLOW_TAB_WARMUP_MS)); // แท็บอุ่นแล้วได้ score ดีกว่า
  }
  flowTabId = tab.id;
  await reviveIfDead(tab.id);
  const parked = await parkOnProject(tab.id, projectId, exact);
  if (activate) await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
  const current = await chrome.tabs.get(tab.id);
  if (!isFlowAppUrl(current.url)) {
    flowTabId = null;
    throw Object.assign(new Error(`แท็บ Flow ยังไม่อยู่ที่ flow.google.com (${current.url || "unknown"}) — เปิด Flow และล็อกอินแล้วลองใหม่`), { code: "FLOW_WRONG_HOST" });
  }
  return { tabId: tab.id, url: current.url, created, parked, onProject: isOnAnyFlowProject(current.url) };
}

async function harvestFlowCookies() {
  const rows = (await Promise.all(["labs.google", "flow.google.com", "google.com", ".google.com"].map((domain) => chrome.cookies.getAll({ domain }).catch(() => [])))).flat();
  const seen = new Map();
  for (const c of rows) {
    const isSession = SESSION_COOKIE.test(c.name);
    const isSso = GOOGLE_SSO_COOKIES.has(c.name);
    if (!isSession && !isSso) continue;
    // ถ้าชื่อซ้ำหลายโฮสต์ ให้ labs.google ก่อน แล้วค่อย flow.google.com แล้วค่อย google.com
    const rank = c.domain.includes("labs.google") ? 0 : c.domain.includes("flow.google") ? 1 : 2;
    const prev = seen.get(c.name);
    if (!prev || rank < prev.rank) seen.set(c.name, { rank, value: c.value, domain: c.domain });
  }
  const sessionNames = [...seen.entries()].filter(([name]) => SESSION_COOKIE.test(name)).map(([name, v]) => `${name}@${v.domain}`);
  const cookieHeader = [...seen.entries()].map(([name, v]) => `${name}=${v.value}`).join("; ");
  if (!sessionNames.length) throw Object.assign(new Error("ไม่พบ session cookie ของ Flow (next-auth/authjs session-token) — เปิด flow.google.com แล้วล็อกอิน"), { code: "FLOW_SIGNED_OUT" });
  return { cookieHeader, sessionNames, count: seen.size };
}

// รันในหน้า Flow (MAIN world) — รอ grecaptcha โหลดแบบ lazy ถึง 20 วิ; ฉีดสคริปต์เองไม่ได้ (Trusted Types + CSP)
async function mintRecaptchaInPage(siteKey, captchaAction) {
  const pageSiteKey = () => {
    try {
      for (const script of document.querySelectorAll('script[src*="recaptcha/"]')) {
        const key = String(script.src || "").match(/[?&]render=([0-9A-Za-z_-]{20,})/)?.[1];
        if (key && key !== "explicit") return key;
      }
    } catch { /* use the page config or fallback */ }
    try {
      const clients = window.___grecaptcha_cfg?.clients;
      const scan = (value, depth) => {
        if (!value || typeof value !== "object" || depth > 6) return null;
        for (const item of Object.values(value)) {
          if (typeof item === "string" && /^6L[0-9A-Za-z_-]{20,}$/.test(item)) return item;
          if (item && typeof item === "object") {
            const found = scan(item, depth + 1);
            if (found) return found;
          }
        }
        return null;
      };
      for (const client of Object.values(clients || {})) {
        const key = scan(client, 0);
        if (key) return key;
      }
    } catch { /* use the fallback */ }
    return siteKey;
  };
  try {
    const deadline = Date.now() + 20_000;
    while ((typeof grecaptcha === "undefined" || !grecaptcha.enterprise) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (typeof grecaptcha === "undefined" || !grecaptcha.enterprise) {
      return { token: null, error: `grecaptcha.enterprise vanished at ${location.href}` };
    }
    await new Promise((resolve) => grecaptcha.enterprise.ready(resolve));
    const key = pageSiteKey();
    const token = await Promise.race([
      grecaptcha.enterprise.execute(key, { action: captchaAction }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("reCAPTCHA execute timed out")), 15_000)),
    ]);
    return { token, error: null, key, siteKeyDiffered: key !== siteKey };
  } catch (error) {
    return { token: null, error: error instanceof Error ? error.message : String(error) };
  }
}

async function mintCaptcha({ captchaAction = "IMAGE_GENERATION", projectId = "" } = {}) {
  const ensured = await ensureFlowTab({ projectId, exact: Boolean(projectId) }); // mint บนหน้าห้องเดียวกับที่จะส่งคำขอ
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt === 1) await new Promise((r) => setTimeout(r, 2_000)); // รอ ไม่ reload (reload ทำให้แย่กว่าเดิม)
    const [res] = await chrome.scripting.executeScript({ target: { tabId: ensured.tabId }, world: "MAIN", func: mintRecaptchaInPage, args: [RECAPTCHA_SITE_KEY, captchaAction] });
    const out = res?.result || {};
    if (out.token) return { token: out.token, tabId: ensured.tabId, action: captchaAction, url: ensured.url, onProject: ensured.onProject, siteKey: out.key || "", knownKey: RECAPTCHA_SITE_KEY };
    if (attempt === 1) throw Object.assign(new Error(`mint captcha ไม่ได้: ${out.error || "unknown"}`), { code: "FLOW_CAPTCHA_FAILED" });
  }
  throw new Error("mint captcha ไม่ได้");
}

// ส่งข้อความให้ content script ของ Flow (flow.js); ถ้าไม่ตอบ (แท็บเปิดค้างก่อนโหลด extension) ฉีดสคริปต์แล้วลองใหม่
// FLOW_CONTENT_VERSION ต้องตรงกับ VERSION ใน flow.js — แท็บที่ค้างสคริปต์รุ่นเก่า (เปิดค้างก่อน reload extension) จะถูกฉีดรุ่นใหม่ทับ (guard ใน flow.js ให้รุ่นสูงกว่าชนะ)
const FLOW_CONTENT_VERSION = 4;
async function sendToFlowTab(tabId, message, timeoutMs = 30_000) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || !isFlowAppUrl(tab.url)) {
    throw Object.assign(new Error(`ไม่ส่ง Flow RPC: แท็บอยู่ที่ ${tab?.url || "unknown"} แต่ batchexecute ต้องใช้ flow.google.com`), { code: "FLOW_WRONG_HOST" });
  }
  try {
    await new Promise((resolve, reject) => chrome.tabs.sendMessage(tabId, { type: "__bmk_flow_ping" }, (r) => chrome.runtime.lastError || !r?.ok || Number(r.version) < FLOW_CONTENT_VERSION ? reject(new Error("no/old flow content script")) : resolve()));
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["src/content/flow.js"] });
    await new Promise((r) => setTimeout(r, 300));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("flow content script ไม่ตอบใน " + Math.round(timeoutMs / 1000) + " วิ"), { code: "EXT_TIMEOUT" })), timeoutMs);
    chrome.tabs.sendMessage(tabId, message, (response) => {
      clearTimeout(timer);
      if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
      if (response?.error) { const e = new Error(response.error); e.code = response.code; e.http = response.http; reject(e); return; }
      resolve(response?.result);
    });
  });
}

// เจนวิดีโอผ่าน batchexecute ในแท็บ Flow: mint token VIDEO_GENERATION บนหน้าห้องนั้น แล้วส่งทันที (เหมือนคนกดในหน้าเว็บ: mint → submit ห่างกัน < 1 วิ)
async function flowVideoSubmit(data) {
  const projectId = String(data.projectId || "");
  const minted = await mintCaptcha({ captchaAction: "VIDEO_GENERATION", projectId });
  const result = await sendToFlowTab(minted.tabId, { type: "flow.video.submit", mode: data.mode || "i2v", prompt: data.prompt, model: data.model, aspect: data.aspect || "portrait", imageMediaId: data.imageMediaId || "", imageMediaIds: data.imageMediaIds || [], crop: data.crop || null, projectId, recaptchaToken: minted.token }, 120_000);
  return { ...result, mintUrl: minted.url, siteKey: minted.siteKey || "" };
}

// อัปโหลด/เจนภาพผ่าน batchexecute ในแท็บ Flow (17/9/2569: aisandbox-pa REST สำหรับภาพใช้ไม่ได้แล้วเหมือนวิดีโอ) — mint token ตาม action แล้วส่งทันที
async function flowImageUpload(data) {
  const projectId = String(data.projectId || "");
  const minted = await mintCaptcha({ captchaAction: "UPLOAD_IMAGE", projectId });
  const result = await sendToFlowTab(minted.tabId, { type: "flow.image.upload", projectId, base64: data.base64 || "", mime: data.mime || "", recaptchaToken: minted.token }, 180_000);
  return { ...result, mintUrl: minted.url };
}
async function flowImageGenerate(data) {
  const projectId = String(data.projectId || "");
  const minted = await mintCaptcha({ captchaAction: "IMAGE_GENERATION", projectId });
  const result = await sendToFlowTab(minted.tabId, { type: "flow.image.generate", projectId, prompt: data.prompt, model: data.model || "NARWHAL", aspect: data.aspect || "portrait", referenceMediaIds: data.referenceMediaIds || [], seed: data.seed || 0, recaptchaToken: minted.token }, 240_000);
  return { ...result, mintUrl: minted.url };
}

// เฉพาะตัวนี้ที่ serialize: มัน navigate แท็บที่ทุก job ใช้ร่วมกัน
function refreshCaptcha({ projectId = "" } = {}) {
  const run = async () => {
    const ensured = await ensureFlowTab({ projectId });
    await chrome.tabs.update(ensured.tabId, { url: "https://flow.google.com/?reload=1" });
    await waitForTabComplete(ensured.tabId, 30_000).catch(() => {});
    await chrome.tabs.update(ensured.tabId, { url: flowProjectUrl(projectId) });
    await waitForTabComplete(ensured.tabId, 30_000).catch(() => {});
    await new Promise((r) => setTimeout(r, 5_000));
    return { refreshed: true, tabId: ensured.tabId };
  };
  const next = refreshChain.then(run, run);
  refreshChain = next.catch(() => {});
  return next;
}

// เปิด/ปลุกแท็บทั้ง 3 ที่แอปต้องใช้ — labs.google/fx เปิดเพื่อต่ออายุ session cookie ที่ labs.google (ตัวที่ API ใช้จริง)
// ถ้า tab มีอยู่แล้วแค่ reload (ให้ next-auth รีเฟรช token) ; activate = เอาแท็บ Flow ขึ้นหน้าให้ผู้ใช้ล็อกอิน/เห็นได้
async function openAllProviders({ activate = false, reload = true } = {}) {
  const out = {};

  // 1) labs.google/fx ก่อนเสมอ: ที่นี่เป็นเจ้าของ session cookie
  let labs = await findTab(isFlowAuthUrl);
  let redirectedFlow = null;
  if (!labs) {
    const t = await chrome.tabs.create({ url: FLOW_ENTRY_URL, active: false });
    await waitForTabComplete(t.id, 30_000).catch(() => {});
    const current = await chrome.tabs.get(t.id).catch(() => t);
    if (isFlowAppUrl(current.url)) redirectedFlow = current;
    else labs = current;
  } else if (reload) {
    await chrome.tabs.reload(labs.id).catch(() => {});
    await waitForTabComplete(labs.id, 30_000).catch(() => {});
  }

  let hasSession = await hasFlowSessionCookie();
  for (let attempt = 0; attempt < 6 && !hasSession; attempt += 1) {
    await new Promise((r) => setTimeout(r, 700));
    hasSession = await hasFlowSessionCookie();
  }
  const authTab = labs || redirectedFlow;
  out.labs = { tabId: authTab?.id ?? null, url: authTab?.url || "", authenticated: hasSession };
  if (!hasSession) {
    if (authTab?.id != null) {
      await chrome.tabs.update(authTab.id, { active: true }).catch(() => {});
      const current = await chrome.tabs.get(authTab.id).catch(() => null);
      if (Number.isInteger(current?.windowId)) await chrome.windows.update(current.windowId, { focused: true }).catch(() => {});
    }
    throw Object.assign(new Error("ยังไม่ได้ล็อกอิน Google Labs — กรุณาล็อกอินที่ https://labs.google/fx แล้วกดเชื่อมต่ออีกครั้ง"), { code: "FLOW_SIGNED_OUT" });
  }

  // 2) มี session แล้วจึงเปิดแอป Flow; RPC ทุกชนิดจะใช้แท็บนี้เท่านั้น
  let flowTab = redirectedFlow || await findTab(isFlowAppUrl);
  if (!flowTab) {
    flowTab = await chrome.tabs.create({ url: FLOW_URL, active: activate });
    await waitForTabComplete(flowTab.id, 45_000).catch(() => {});
    await new Promise((r) => setTimeout(r, FLOW_TAB_WARMUP_MS));
    flowTab = await chrome.tabs.get(flowTab.id).catch(() => flowTab);
    out.flow = { tabId: flowTab.id, created: true };
  } else {
    if (reload && !redirectedFlow) {
      await chrome.tabs.reload(flowTab.id).catch(() => {});
      await waitForTabComplete(flowTab.id, 45_000).catch(() => {});
      flowTab = await chrome.tabs.get(flowTab.id).catch(() => flowTab);
    }
    if (activate) await chrome.tabs.update(flowTab.id, { active: true }).catch(() => {});
    out.flow = { tabId: flowTab.id, created: Boolean(redirectedFlow) };
  }
  if (!isFlowAppUrl(flowTab.url)) throw Object.assign(new Error("เปิด flow.google.com ไม่สำเร็จหลังตรวจ session ของ Google Labs"), { code: "FLOW_WRONG_HOST" });
  flowTabId = flowTab.id;

  // 3) Gemini
  const gem = await findTab(isGeminiUrl);
  if (!gem) { const t = await chrome.tabs.create({ url: GEMINI_URL, active: false }); await waitForTabComplete(t.id, 30_000).catch(() => {}); state.geminiTabId = t.id; out.gemini = { tabId: t.id, created: true }; }
  else out.gemini = { tabId: gem.id, created: false };
  await new Promise((r) => setTimeout(r, 1500));
  return out;
}

async function flowStatus() {
  const [tab, authTab] = await Promise.all([findTab(isFlowAppUrl), findTab(isFlowAuthUrl)]);
  let hasSession = false;
  try { hasSession = await hasFlowSessionCookie(); } catch { /* ไม่มีสิทธิ์ */ }
  return { tabOpen: !!tab, tabId: tab?.id || null, authTabOpen: !!authTab, hasSessionCookie: hasSession, needsLabsLogin: !hasSession, url: tab ? new URL(tab.url).origin : null, onProject: tab ? isOnAnyFlowProject(tab.url) : false, marketing: tab ? isFlowMarketingUrl(tab.url) : false };
}

// ---------------------------------------------------------------- lifecycle
// MV3 service worker ถูกฆ่าเมื่อว่าง ~30 วิ — ปลุกให้ลองต่อ bridge จากทุกทาง: alarm ทุก 30 วิ, ติดตั้ง/สตาร์ท,
// แท็บถูกเปิด/สลับ, และ interval ระหว่างที่ SW ยังตื่นอยู่ (กันเคส bridge รีสตาร์ทระหว่างที่ SW ตื่น)
let connecting = null;
function tryConnect() {
  if (ws?.open || connecting) return;
  connecting = connectBridge().catch((error) => { state.lastError = error?.message || String(error); }).finally(() => { connecting = null; });
}
chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create("bmk-keepalive", { periodInMinutes: 0.5 }); tryConnect(); });
chrome.runtime.onStartup.addListener(tryConnect);
chrome.alarms.create("bmk-keepalive", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === "bmk-keepalive") tryConnect(); });
chrome.tabs.onActivated.addListener(tryConnect);
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === "complete") tryConnect(); });

// ---------------------------------------------------------------- ดักคำขอเจนจริงของหน้า Flow ที่ระดับ network (เห็นแม้ยิงจาก worker) — เทียบกับคำขอของเรา
const CAPTURE_URLS = ["https://aisandbox-pa.googleapis.com/v1/video:*", "https://aisandbox-pa.googleapis.com/v1/projects/*/flowMedia:*", "https://aisandbox-pa.googleapis.com/v1/flow/*", "https://*.googleapis.com/*batchAsyncGenerateVideo*", "https://*.googleapis.com/*batchGenerateImages*"];
const pendingCaptures = new Map(); // requestId -> {url, method, body, initiator, at}
function scrubJson(text) {
  return String(text || "").replace(/"token":"[^"]+"/g, '"token":"…"').replace(/"recaptchaToken":"[^"]+"/g, '"recaptchaToken":"…"').replace(/"sessionId":"[^"]+"/g, '"sessionId":"…"');
}
function decodeBody(details) {
  try {
    const raw = details.requestBody?.raw;
    if (raw && raw.length) return new TextDecoder().decode(raw[0].bytes).slice(0, 30000);
    if (details.requestBody?.formData) return JSON.stringify(details.requestBody.formData).slice(0, 30000);
  } catch { /* ignore */ }
  return "";
}
try {
  chrome.webRequest.onBeforeRequest.addListener((details) => {
    if (details.method !== "POST") return;
    if (details.initiator && /127\.0\.0\.1|localhost/.test(details.initiator)) return;
    pendingCaptures.set(details.requestId, { url: details.url, method: details.method, body: scrubJson(decodeBody(details)), initiator: details.initiator || "", type: details.type, at: Date.now() });
  }, { urls: CAPTURE_URLS }, ["requestBody"]);
  chrome.webRequest.onBeforeSendHeaders.addListener((details) => {
    const c = pendingCaptures.get(details.requestId);
    if (!c) return;
    c.headers = (details.requestHeaders || []).map((h) => `${h.name}: ${/authorization|cookie/i.test(h.name) ? `${String(h.value || "").slice(0, 12)}…(${String(h.value || "").length})` : String(h.value || "").slice(0, 200)}`);
  }, { urls: CAPTURE_URLS }, ["requestHeaders"]);
  chrome.webRequest.onCompleted.addListener((details) => {
    const c = pendingCaptures.get(details.requestId); if (!c) return; pendingCaptures.delete(details.requestId);
    try { if (state.connected && ws) ws.send(envelope(MSG.EXT_CAPTURE, { ...c, status: details.statusCode, page: "webRequest", source: "webRequest" })); } catch { /* ignore */ }
  }, { urls: CAPTURE_URLS });
  chrome.webRequest.onErrorOccurred.addListener((details) => { pendingCaptures.delete(details.requestId); }, { urls: CAPTURE_URLS });
} catch (e) { console.warn("webRequest capture unavailable", e); }
setInterval(tryConnect, 5000);
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "bmk.wake") { tryConnect(); sendResponse({ ok: true, connected: state.connected }); return false; }
  if (msg?.type === "bmk.capture") { try { if (state.connected && ws) ws.send(envelope(MSG.EXT_CAPTURE, msg.payload || {})); } catch { /* ignore */ } sendResponse({ ok: true }); return false; }
  if (msg?.type === "popup.status") { sendResponse({ ...state, version: VERSION }); return false; }
  if (msg?.type === "popup.reconnect") { ws?.close(); ws = null; connecting = null; tryConnect(); sendResponse({ ok: true }); return false; }
  if (msg?.type === "popup.openGemini") { void ensureGeminiTab(true); sendResponse({ ok: true }); return false; }
  return false;
});
tryConnect();
