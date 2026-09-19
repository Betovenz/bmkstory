// BMKODE STORY bridge — HTTP static + WebSocket ui.state + JSON store (0 dependency)
//
// Extension (extension/) ต่อเข้าที่ /ws/extension → Gemini ผ่านแท็บจริง; Flow client ตามมาใน milestone 3
// ทุกอย่างที่ UI ทำ (โปรเจกต์ ห้องแชท ตาราง shot ตัวละคร ตั้งค่า) เขียนลง data/ จริง
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { acceptUpgrade } from "./ws.mjs";
import { JsonStore, ChatStore, newId, nowIso } from "./store.mjs";
import { MSG, ACTION, DEFAULT_PORT, PORT_SCAN_SPAN, SERVICE, PROTOCOL_VERSION, EXTENSION_VERSION, EXTENSION_VERSION_MIN, envelope } from "../shared/protocol.mjs";
import { ExtensionRegistry } from "./extension-registry.mjs";
import { Runner } from "./runner.mjs";
import * as flowClient from "./flow-client.mjs";
import { spawn } from "node:child_process";
import { engines as assembleEngines } from "./assemble.mjs";
import {
  QUICK_PROMPTS_DEFAULT, parsePlanFromText, buildBriefPrompt, estimateCredits, dialogueLimits,
  resolveShotModel, shotSeconds, registerCustomStyles, DEFAULT_IMAGE_STYLE, buildShotPrompts, locationKey, propKey, shotProps,
  salvagePlanText, extractShotsFromText, mergePlanParts, expectedShotCount, continuePlanPrompt,
} from "../shared/catalog.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const DATA_DIR = process.env.BMKODE_DATA_DIR || path.join(ROOT, "data");
const MEDIA_DIR = process.env.BMKODE_MEDIA_DIR || path.join(os.homedir(), "Documents", "BMKODE STORY");
const WEB_DIR = path.join(ROOT, "web");
const SHARED_DIR = path.join(ROOT, "shared");

const store = new JsonStore(path.join(DATA_DIR, "bmkode.json"), {
  settings: { theme: "dark", mediaDir: MEDIA_DIR, concurrency: 4, videoFamily: "veo_free", audioFailurePreference: "BLOCK_SILENCED_VIDEOS", dailyGoal: 20, assembleMethod: "auto", musicVolume: 0.18, ffmpegPath: "", videoMode: "i2v", parallelImages: 3, parallelVideos: 3, videoTransport: "rpc" },
  projects: [],
  characters: [],
  chats: [],
  quickPrompts: QUICK_PROMPTS_DEFAULT,
  orderSeq: 141,
  seeded: false,
  ui: {},          // สถานะหน้าจอล่าสุด (หน้า, โปรเจกต์, ห้องแชท, ขั้น Brief, แท็บ, ร่างข้อความ, ตัวเลือกประกอบ) — เปิดแอปรอบถัดไปไปต่อจุดเดิม
});
// built-in prompts are product code, not user data: refresh them on every bridge start while preserving user-created buttons.
store.data.quickPrompts = [...QUICK_PROMPTS_DEFAULT.map((q) => ({ ...q })), ...(store.data.quickPrompts || []).filter((q) => q.custom)];
const activityStore = new JsonStore(path.join(DATA_DIR, "activity.json"), { items: [] });
registerCustomStyles(store.data.settings.customStyles); // สไตล์ที่ผู้ใช้เพิ่มเอง ให้ prompt builder รู้จักตั้งแต่เริ่ม
// รหัสโปรเจกต์ = ชื่อโฟลเดอร์ใน mediaDir: สุ่มแบบ "ASK-00AB01" (3 ตัวอักษร + 6 ตัวอักษร/ตัวเลข) แทนเลขเรียง —
// เลขเรียง (0143…) ซ้ำได้เมื่อลบโปรเจกต์แล้วโฟลเดอร์เก่ายังอยู่ หรือ data/ ถูกรีเซ็ต → ไฟล์ของสองเรื่องปนในโฟลเดอร์เดียว
function newProjectCode() {
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ", A = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789"; // ตัด I/O กันสับสนกับ 1/0
  const pick = (set, n) => Array.from({ length: n }, () => set[crypto.randomInt(set.length)]).join("");
  const taken = new Set(store.data.projects.map((p) => String(p.orderNo || "").toUpperCase()));
  try { for (const d of fs.readdirSync(store.data.settings.mediaDir)) taken.add(String(d).toUpperCase()); } catch { /* โฟลเดอร์ยังไม่มี */ }
  for (let i = 0; i < 100; i += 1) { const code = `${pick(L, 3)}-${pick(A, 6)}`; if (!taken.has(code)) return code; }
  return `${pick(L, 3)}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}
const MAX_ACTIVITY = 300;
// บันทึกการกระทำสำคัญ (ไม่ใช่ debug log) — โชว์บน Dashboard "ทำต่อจากรอบที่แล้ว" และไว้ย้อนดูว่าทำอะไรไปแล้ว
function activity(kind, text, meta = {}) {
  const entry = { id: newId("act"), at: nowIso(), kind, text: String(text), ...meta };
  activityStore.data.items.push(entry);
  if (activityStore.data.items.length > MAX_ACTIVITY) activityStore.data.items.splice(0, activityStore.data.items.length - MAX_ACTIVITY);
  activityStore.saveSoon();
  return entry;
}
const chats = new ChatStore(path.join(DATA_DIR, "chats"));
const clients = new Set();
const chatJobs = new Map(); // conversationId -> AbortController ของคำขอ Gemini ที่กำลังรอ
const logs = [];
const MAX_LOGS = 400;

// ------------------------------------------------------------------ provider status (จริง)
// extension: จาก registry · gemini/flow: ถาม extension ทุก 30 วิ (และทันทีเมื่อต่อใหม่) — cache ไว้ตอบ UI
const registry = new ExtensionRegistry({ log: (m, l) => log(m, l) });
const providerCache = { gemini: null, flow: null, checkedAt: null, error: "", flowProbe: null };

function providerStatus() {
  const ext = registry.status();
  const g = ext.connected && ext.compatible ? providerCache.gemini : null;
  const f = ext.connected && ext.compatible ? providerCache.flow : null;
  return {
    extension: ext,
    flow: {
      sessionState: providerCache.flowProbe?.tokenRejected ? "token_rejected" : providerCache.flowProbe?.authenticated ? "authenticated" : f?.hasSessionCookie ? "tab_ready" : f?.tabOpen ? "needs_login" : "offline",
      credits: providerCache.flowProbe?.credits ?? null, tier: providerCache.flowProbe?.tier ?? null, email: providerCache.flowProbe?.email ?? null,
      checkedAt: providerCache.flowProbe?.at || providerCache.checkedAt, tabOpen: !!f?.tabOpen, probeError: providerCache.flowProbe?.error || null,
    },
    gemini: { tabReady: !!g?.tabReady, signedIn: !!g?.signedIn, limited: !!g?.limited, limitResetAt: g?.limitResetAt || null, model: g?.model || "", reason: g?.reason || providerCache.error || (ext.connected ? "" : "ต้องมี Extension ก่อน"), checkedAt: providerCache.checkedAt },
  };
}

let providerPollTimer = null;
async function pollProviders(reason = "poll") {
  const ext = registry.status();
  if (!ext.connected || !ext.compatible) { providerCache.gemini = null; providerCache.flow = null; pushState(); return; }
  const startedAt = Date.now();
  try {
    const r = await registry.command(ACTION.STATUS, {}, { timeoutMs: 30_000 });
    providerCache.gemini = r?.gemini || null;
    providerCache.flow = r?.flow || null;
    providerCache.error = "";
    if (r?.flow?.hasSessionCookie) {
      try {
        const probe = await runner.probe(AbortSignal.timeout(60_000));
        providerCache.flowProbe = { ...probe, at: nowIso() };
        trace("flow probe", true, Date.now() - startedAt, `credits=${probe.credits ?? "?"} tier=${probe.tier ?? "?"}`);
      } catch (error) {
        providerCache.flowProbe = { authenticated: false, error: error.message, at: nowIso() };
        trace("flow probe", false, Date.now() - startedAt, error.message);
      }
    } else if (!r?.flow?.hasSessionCookie) providerCache.flowProbe = null;
    trace(`ext status (${reason})`, true, Date.now() - startedAt, `gemini=${r?.gemini?.tabReady ? (r.gemini.limited ? "limited" : "ready") : "no-tab"} flow=${r?.flow?.tabOpen ? "tab" : "no-tab"}`);
  } catch (error) {
    providerCache.error = error.message;
    trace(`ext status (${reason})`, false, Date.now() - startedAt, error.message);
  }
  providerCache.checkedAt = nowIso();
  pushState();
}
function scheduleProviderPoll() {
  clearInterval(providerPollTimer);
  providerPollTimer = setInterval(() => { void pollProviders(); }, 30_000);
  providerPollTimer.unref?.();
}
registry.on("change", () => { pushState(); void pollProviders("hello"); void autoOpenProviders("extension"); });
// คำขอจริงที่หน้า Flow ยิงเอง (ดักโดย extension) → เก็บไว้ดูรูปแบบ (model key / ฟิลด์ความยาว) ที่ data/flow-captures.json
registry.on("capture", (d) => {
  try {
    const file = path.join(DATA_DIR, "flow-captures.json");
    let arr = []; try { arr = JSON.parse(fs.readFileSync(file, "utf8")); } catch { arr = []; }
    arr.push({ at: nowIso(), ...d }); arr = arr.slice(-50);
    fs.writeFileSync(file, JSON.stringify(arr, null, 2));
    let summary = "";
    try { const b = JSON.parse(d.body); const req = b?.requests?.[0] || b; summary = `fields: ${Object.keys(req).join(", ")}${req.videoModelKey ? ` · model=${req.videoModelKey}` : ""}`; } catch { summary = String(d.body || "").slice(0, 120); }
    const name = String(d.url || "").split("/").pop().split("?")[0];
    if (String(d.url || "") === "grecaptcha.execute") log(`Flow page ขอ reCAPTCHA: ${String(d.body || "").slice(0, 200)}`, "info");
    else if (d.source === "webRequest") log(`Flow page → ${name} (HTTP ${d.status}) from ${d.initiator || "?"} · ${summary} · headers: ${(d.headers || []).filter((h) => /^(x-|authorization|content-type|origin|referer|x-goog)/i.test(h)).join(" | ").slice(0, 600)}`, "info");
    else if (/video:|flowMedia:|rpcids=(MZZa6b|eb1hJf)/.test(String(d.url || ""))) log(`Flow capture ${name} (HTTP ${d.status}) → data/flow-captures.json · ${summary}`, "info");
  } catch (e) { log(`capture error: ${e.message}`, "warn"); }
});

// ตอนเข้าแอป: เปิดแท็บ gemini.google.com/app + labs.google/fx + flow.google.com ให้เองครั้งเดียวต่อการเชื่อมต่อ extension (เปิดเบื้องหลัง ไม่แย่งโฟกัส)
let autoOpenedFor = null;
async function autoOpenProviders(reason) {
  const ext = registry.status();
  if (!ext.connected || !ext.compatible || clients.size === 0) return;
  if (autoOpenedFor === ext.installId) return;
  autoOpenedFor = ext.installId;
  try {
    await registry.command(ACTION.PROVIDER_OPEN_ALL, { activate: false, reload: false }, { timeoutMs: 120_000 });
    log(`เปิดแท็บ Gemini / labs.google / Flow ให้อัตโนมัติ (${reason})`, "info");
    runner.session = null;
    await pollProviders("autoOpen");
  } catch (error) {
    autoOpenedFor = null;
    log(`เปิดแท็บ provider อัตโนมัติไม่สำเร็จ: ${error.message}`, "warn");
  }
}

const runner = new Runner({
  registry, store, log, trace,
  mediaDir: store.data.settings.mediaDir,
  mediaBaseUrl: "", // เติมตอน listen (ต้องรู้พอร์ต)
  onProgress: (p) => {
    broadcast(MSG.JOB_PROGRESS, p); pushState();
    if (p.kind === "project" && ["done", "failed", "stopped"].includes(p.stage)) { const pr = store.data.projects.find((x) => x.id === p.projectId); if (pr) activity(`run.${p.stage}`, p.stage === "done" ? `เจน "${pr.title}" เสร็จ ${pr.shots.length} ช็อต${pr.final ? " + ประกอบแล้ว" : ""}` : p.stage === "failed" ? `"${pr.title}" ล้มเหลว: ${String(pr.error || "").slice(0, 80)}` : `หยุด "${pr.title}"`, { projectId: pr.id, page: p.stage === "done" ? "output" : "queue" }); }
  },
});
flowClient.setTracer((t) => trace(`flow ${t.label}`, t.ok, t.ms, t.error || (t.status ? `HTTP ${t.status}` : "")));

// ------------------------------------------------------------------ log
function log(message, level = "info", meta = null, channel = "general") {
  const entry = { id: newId("log"), at: nowIso(), level, channel, message: String(message), meta };
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs.splice(0, logs.length - MAX_LOGS);
  broadcast(MSG.LOG, entry);
  const tag = level === "error" ? "ERR " : level === "warn" ? "WARN" : "info";
  console.log(`[${tag}] ${entry.message}`);
  return entry;
}

function trace(label, ok, ms, detail = "") {
  log(`${label} ${detail}`.trim(), ok ? "debug" : "error", { ms, ok }, "dev");
}

// ------------------------------------------------------------------ seed (ตัวอย่างเริ่มต้น — ลบได้)
function seedIfEmpty() {
  if (store.data.seeded) return;
  const sampleFile = path.join(ROOT, "server", "seed", "chat-sample.json");
  const sample = fs.existsSync(sampleFile) ? JSON.parse(fs.readFileSync(sampleFile, "utf8")) : { turns: [] };
  const charA = { id: newId("chr"), name: "ปลาหมึกน้อย", look: "ปลาหมึกสีชมพูตัวเล็ก ตากลมโต ขี้สงสัย", style: "3D Pixar", voice: "เสียงหญิง 01", sheetUrl: null, sheetMediaId: null, createdAt: nowIso() };
  const charB = { id: newId("chr"), name: "เต่าแก่", look: "เต่าทะเลแก่ กระดองมีตะไคร่ ตาอ่อนโยน", style: "3D Pixar", voice: "เสียงชาย 03", sheetUrl: null, sheetMediaId: null, createdAt: nowIso() };
  const chatId = newId("c");
  const project = {
    id: newId("prj"), orderNo: newProjectCode(),
    title: "ปลาหมึกจิ๋ว EP.1", kind: "viral", platform: "tiktok", aspect: "9:16", targetSeconds: 30, shotSeconds: 8, shotCount: 4,
    videoFamily: "veo_free", imageStyle: "3D Pixar", tone: "น่ารัก",
    characters: [{ characterId: charA.id, name: charA.name, look: charA.look, voice: charA.voice }, { characterId: charB.id, name: charB.name, look: charB.look, voice: charB.voice }],
    world: "แนวปะการังใต้ทะเลลึก แสงส่องจากผิวน้ำเป็นริ้ว ซากเรือเก่าและถ้ำเรืองแสงสีฟ้าอมเขียว",
    synopsis: "ปลาหมึกน้อยได้ยินเรื่องเล่าถึงเมืองเรืองแสงใต้ทะเล จึงออกตามหาโดยมีเต่าแก่ชี้ทาง",
    status: "storyboard", conversationIds: [chatId], planVersion: 1,
    plan: {
      logline: "ปลาหมึกน้อยตามหาเมืองเรืองแสงใต้ทะเล โดยมีเต่าแก่ชี้ทาง", kind: "viral",
      structure: [{ label: "Hook", shots: [1] }, { label: "Act 1", shots: [2, 3] }, { label: "Climax", shots: [4] }],
    },
    shots: [
      { id: newId("sh"), n: 1, sec: 8, visual: "แสงส่องจากผิวน้ำลงมากระทบแนวปะการัง ปลาหมึกน้อยสีชมพูโผล่จากซอกหิน", motion: "กล้องแพนลงช้า ๆ จากผิวน้ำถึงซอกหิน", dialogue: "คุณเคยสงสัยไหม ว่าใต้ทะเลลึกลงไป มีใครซ่อนอยู่บ้าง", characters: ["ปลาหมึกน้อย"], scene: "", status: "draft" },
      { id: newId("sh"), n: 2, sec: 8, visual: "ปลาหมึกน้อยเจอเต่าทะเลแก่นอนอยู่ใต้ซากเรือไม้ผุ", motion: "กล้องติดตามด้านข้าง โคลสอัพสายตาทั้งคู่", dialogue: "คุณเต่า คุณรู้ไหมว่าเมืองเรืองแสงที่ทุกคนเล่าถึง มันมีอยู่จริงหรือเปล่า ฉันอยากไปเห็นสักครั้ง", characters: ["ปลาหมึกน้อย", "เต่าแก่"], scene: "ซีน A", status: "draft" },
      { id: newId("sh"), n: 3, sec: 8, visual: "เต่าแก่ชี้ครีบไปยังแสงสีฟ้าอมเขียวที่ลอดออกจากปากถ้ำ", motion: "ดอลลี่เข้าหาปากถ้ำ แสงสว่างขึ้นเรื่อย ๆ", dialogue: "ตามแสงนั้นไป แล้วเจ้าจะพบคำตอบ", characters: ["ปลาหมึกน้อย", "เต่าแก่"], scene: "ซีน A", status: "draft" },
      { id: newId("sh"), n: 4, sec: 8, visual: "ปลาหมึกน้อยว่ายเข้าถ้ำ เผยเมืองใต้น้ำเรืองแสงทั้งเมือง", motion: "เครนอัพเปิดเผยเมืองเต็มเฟรม", dialogue: "", characters: ["ปลาหมึกน้อย"], scene: "", status: "draft" },
    ],
    final: null, createdAt: nowIso(), updatedAt: nowIso(), sample: true,
  };
  const messages = [];
  for (const turn of sample.turns || []) {
    messages.push({ id: newId("m"), role: "user", text: turn.q, at: nowIso() });
    messages.push({ id: newId("m"), role: "assistant", text: turn.a, at: nowIso() });
  }
  chats.write(chatId, { conversationId: chatId, gemini: { cid: "", rid: "", rcid: "" }, messages });
  store.data.chats.push({ conversationId: chatId, title: "ไอเดียการ์ตูนทะเล", projectId: project.id, icon: "water", lastMessage: messages.at(-1)?.text.slice(0, 60) || "", lastMessageAt: nowIso(), messageCount: messages.length, createdAt: nowIso() });
  store.data.characters.push(charA, charB);
  store.data.projects.push(project);
  store.data.seeded = true;
  store.save();
  log("สร้างข้อมูลตัวอย่างครั้งแรก: โปรเจกต์ 'ปลาหมึกจิ๋ว EP.1' + ห้องแชทจาก HAR (ลบได้)", "info");
}

// ------------------------------------------------------------------ state snapshot
function stats() {
  const today = nowIso().slice(0, 10);
  const doneToday = store.data.projects.filter((p) => p.status === "done" && String(p.updatedAt || "").startsWith(today)).length;
  const generatingShots = store.data.projects.filter((p) => p.status === "generating").reduce((n, p) => n + p.shots.filter((s) => s.status === "image" || s.status === "video").length, 0);
  // เครดิตที่ใช้วันนี้ = วิดีโอที่เสร็จวันนี้ด้วยโมเดลที่เสียเครดิต (ภาพ/Veo ฟรี = 0)
  let creditsUsedToday = 0;
  for (const p of store.data.projects) for (const s of p.shots) if (s.video?.status === "done" && s.video.startedAt && new Date(s.video.startedAt).toISOString().startsWith(today)) creditsUsedToday += resolveShotModel(p.videoFamily, s.sec).credits;
  return { doneToday, creditsUsedToday, generatingShots };
}

function snapshot() {
  const providers = providerStatus();
  const locationLibrary = store.data.projects.flatMap((p) => (p.locations || []).filter((l) => l?.name && (l.url || l.file)).map((l) => ({ ...l, id: `${p.id}::${l.key || locationKey(l.name)}`, projectId: p.id, projectTitle: p.title })));
  return {
    bridge: { version: VERSION, port: listeningPort, mediaDir: store.data.settings.mediaDir, dataDir: DATA_DIR },
    ...providers,
    settings: store.data.settings,
    projects: store.data.projects,
    characters: store.data.characters,
    locationLibrary,
    chats: store.data.chats,
    quickPrompts: store.data.quickPrompts,
    queue: { running: runner.running, lanes: store.data.settings.concurrency, items: store.data.projects.filter((p) => ["queued", "generating", "failed", "stopped"].includes(p.status)).map((p) => queueItemFor(p)) },
    stats: stats(),
    ui: store.data.ui || {},
    activity: activityStore.data.items.slice(-40).reverse(),
    music: listMusic(),
    assembleEngines: assembleEngines(store.data.settings),
    logs: logs.slice(-120),
  };
}

// กู้ sheet ของตัวละครจากไฟล์ในโฟลเดอร์ characters/ (กรณีข้อมูลในคลังหาย เช่น bridge สองตัวเขียนทับกัน)
function restoreCharacterSheets() {
  const dir = path.join(store.data.settings.mediaDir, "characters");
  if (!fs.existsSync(dir)) return;
  let restored = 0;
  const files = fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
  for (const c of store.data.characters) {
    if (c.sheetFile && fs.existsSync(c.sheetFile)) continue;
    const mine = files.filter((f) => f.startsWith(`${c.id}-`));
    if (!mine.length) continue;
    const name = mine.at(-1);
    c.sheetFile = path.join(dir, name);
    c.sheetUrl = `http://127.0.0.1:${listeningPort}/media/characters/${encodeURIComponent(name)}`;
    restored += 1;
  }
  for (const p of store.data.projects) for (const pc of p.characters || []) { const lib = store.data.characters.find((x) => x.id === pc.characterId); if (lib?.sheetUrl && !pc.sheetUrl) { pc.sheetUrl = lib.sheetUrl; pc.sheetFile = lib.sheetFile; } }
  if (restored) { log(`กู้ character sheet จากไฟล์ในเครื่อง ${restored} ตัว`, "info"); store.saveSoon(); }
}

// bridge ถูกปิดขณะเจน → โปรเจกต์ค้างสถานะ generating โดยไม่มี runner: ตั้งเป็น stopped (เก็บ checkpoint ไว้ กด "ทำต่อจากที่ค้าง" แล้ว poll/เจนต่อได้)
// ขั้นที่ค้าง "running" (ภาพ/วิดีโอ/ตัวละคร/ฉาก) ของโปรเจกต์ → ตั้งเป็น stopped ให้ UI หยุดนับเวลา และช็อตกลับไปรอคิว — คืนจำนวนที่แก้
function settleProject(p, reason = "หยุด") {
  let n = 0;
  for (const s of p.shots || []) {
    for (const kind of ["image", "video"]) { const st = s[kind]; if (st && st.status === "running") { st.status = "stopped"; st.stage = reason; st.ms = Date.now() - (st.startedAt || Date.now()); n += 1; } }
    if (s.status === "image" || s.status === "video") { s.status = "queued"; n += 1; }
    delete s.prep; delete s.prepFocus; delete s.waitVideo;
  }
  if (p.runtime) { p.runtime.characterStage = null; p.runtime.locationStage = null; p.runtime.assembleStage = null; p.runtime.busyItems = []; }
  return n;
}

function reconcileInterrupted() {
  let n = 0;
  for (const p of store.data.projects) if (p.runtime) { p.runtime.busyItems = []; if (p.runtime.characterStage) p.runtime.characterStage = null; if (p.runtime.locationStage) p.runtime.locationStage = null; }
  for (const p of store.data.projects) if (p.status === "queued") settleProject(p, "bridge ปิด");
  for (const p of store.data.projects) {
    if (!["generating", "assembling"].includes(p.status)) continue;
    p.status = "stopped"; p.error = "bridge ถูกปิดระหว่างเจน — กด \"ทำต่อจากที่ค้าง\" เพื่อเจนต่อจากช็อตที่ค้าง";
    settleProject(p, "bridge ปิด");
    n += 1;
  }
  if (n) { log(`พบ ${n} โปรเจกต์ที่ค้างจากรอบก่อน — ตั้งเป็น "หยุด" ไว้ กดทำต่อได้จากหน้าคิว`, "warn"); store.saveSoon(); }
}

// ไฟล์สื่อที่ถูกลบ/ย้ายจากดิสก์ (เช่น ผู้ใช้ลบโฟลเดอร์ <orderNo>/) → ล้าง reference ในโปรเจกต์ ไม่ให้ UI โชว์รูปแตก และให้ runner เจนใหม่ให้เอง
function reconcileMissingMedia() {
  let n = 0;
  const gone = (f) => f && !fs.existsSync(f);
  for (const p of store.data.projects) {
    for (const s of p.shots || []) {
      if (s.image && gone(s.image.file)) { s.image = null; if (s.status === "done") s.status = "draft"; n += 1; }
      if (s.video && gone(s.video.file)) { s.video = null; if (s.status === "done") s.status = "draft"; n += 1; }
    }
    for (const l of p.locations || []) if (gone(l.file)) { l.file = null; l.url = null; l.mediaId = null; n += 1; }
    if (p.final && gone(p.final.file)) { p.final = null; if (p.status === "done") p.status = "storyboard"; n += 1; }
    for (const c of p.characters || []) if (c.sheetFile && gone(c.sheetFile)) { c.sheetFile = null; c.sheetUrl = null; n += 1; }
  }
  for (const c of store.data.characters) if (c.sheetFile && gone(c.sheetFile)) { c.sheetFile = null; c.sheetUrl = null; c.sheetMediaId = null; n += 1; }
  if (n) { log(`พบไฟล์สื่อที่หายจากดิสก์ ${n} รายการ — ล้าง reference แล้ว (จะเจนใหม่ให้ตอนรัน)`, "warn"); store.saveSoon(); }
}

function musicDir() { const d = path.join(store.data.settings.mediaDir, "music"); fs.mkdirSync(d, { recursive: true }); return d; }
function listMusic() {
  try { return fs.readdirSync(musicDir()).filter((f) => /\.(mp3|m4a|aac|wav|ogg)$/i.test(f)).map((f) => ({ name: f, bytes: fs.statSync(path.join(musicDir(), f)).size })); } catch { return []; }
}

function queueItemFor(p) {
  return {
    projectId: p.id, title: p.title, status: p.status,
    total: p.shots.length, done: p.shots.filter((s) => s.status === "done").length,
    shots: p.shots.map((s) => ({ id: s.id, n: s.n, status: s.status, image: s.image || null, video: s.video || null, error: s.error || null, prep: s.prep || null, waitVideo: s.waitVideo === true })),
    rooms: p.runtime?.rooms || 0, retries: p.runtime?.retries || 0, roomNote: p.runtime?.roomNote || "", error: p.error || null, characterStage: p.runtime?.characterStage || null, locationStage: p.runtime?.locationStage || null,
    characters: (p.characters || []).map((c) => ({ name: c.name, sheetUrl: c.sheetUrl || store.data.characters.find((x) => x.id === c.characterId)?.sheetUrl || null })),
  };
}

function send(ws, type, data) {
  try { ws.send(JSON.stringify(envelope(type, data))); } catch { /* ปิดไปแล้ว */ }
}

function broadcast(type, data) {
  for (const ws of clients) send(ws, type, data);
}

let broadcastTimer = null;
function pushState() {
  store.saveSoon();
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => { broadcastTimer = null; broadcast(MSG.UI_STATE, snapshot()); }, 30);
}

// ------------------------------------------------------------------ helpers
function findProject(id) {
  const p = store.data.projects.find((x) => x.id === id);
  if (!p) throw new Error("ไม่พบโปรเจกต์");
  return p;
}

function touch(p) { p.updatedAt = nowIso(); }

function renumber(p) { p.shots.forEach((s, i) => { s.n = i + 1; }); }

function chatMeta(id) {
  const m = store.data.chats.find((c) => c.conversationId === id);
  if (!m) throw new Error("ไม่พบห้องแชท");
  return m;
}

// id ห้อง Gemini จริงรูปแบบ c_<16 hex> — อย่างอื่น (เช่นจากตัวปลอม/ข้อมูลเสีย) ให้ถือว่ายังไม่ผูก
const GEMINI_CID_RE = /^c_[0-9a-f]{12,20}$/;
function validGemini(g) {
  return g && GEMINI_CID_RE.test(String(g.cid || "")) ? { cid: g.cid, rid: String(g.rid || ""), rcid: String(g.rcid || "") } : { cid: "", rid: "", rcid: "" };
}

function updateChatMeta(id, doc) {
  const m = chatMeta(id);
  m.geminiCid = validGemini(doc.gemini).cid || null;
  const last = doc.messages.at(-1);
  m.lastMessage = last ? String(last.text || "").slice(0, 60) : "";
  m.lastMessageAt = last?.at || m.lastMessageAt;
  m.messageCount = doc.messages.length;
}

function newChat({ title = "", projectId = null, icon = "forum" } = {}) {
  const id = newId("c");
  chats.write(id, { conversationId: id, gemini: { cid: "", rid: "", rcid: "" }, messages: [] });
  const meta = { conversationId: id, title: title || "ห้องใหม่", projectId, icon, lastMessage: "", lastMessageAt: nowIso(), messageCount: 0, createdAt: nowIso() };
  store.data.chats.unshift(meta);
  return meta;
}

// ------------------------------------------------------------------ commands from UI
const handlers = {
  [MSG.UI_HELLO](ws) {
    send(ws, MSG.UI_STATE, snapshot());
    void autoOpenProviders("ui.hello");
  },

  // จำสถานะหน้าจอ (merge ทีละ key) — ไม่ broadcast state ทุกครั้ง (ถี่) แค่บันทึกลงดิสก์
  [MSG.UI_REMEMBER](ws, data) {
    const allowed = ["page", "projView", "briefStep", "projectId", "chatId", "outputId", "settingsTab", "logOpen", "logTab", "plannerDraft", "chatDraft", "assemble", "brief", "selectedShot", "tlSelected", "roomFilter", "charFilter", "lastPage", "projectList", "projectFilter"];
    const ui = store.data.ui || (store.data.ui = {});
    for (const key of allowed) if (key in data) { if (data[key] === null || data[key] === undefined) delete ui[key]; else ui[key] = data[key]; }
    ui.at = nowIso();
    store.saveSoon();
  },

  [MSG.ACTIVITY_CLEAR]() { activityStore.data.items = []; activityStore.save(); pushState(); },

  [MSG.SETTINGS_UPDATE](ws, data) {
    const allowed = ["theme", "mediaDir", "concurrency", "videoFamily", "audioFailurePreference", "dailyGoal", "assembleMethod", "musicVolume", "ffmpegPath", "videoMode", "parallelImages", "parallelVideos", "videoTransport", "customStyles"];
    for (const key of allowed) if (key in data) store.data.settings[key] = data[key];
    // สไตล์ภาพยนตร์ที่ผู้ใช้เพิ่มเอง: [{ name, render }] — กรองของว่าง/ซ้ำ แล้วลงทะเบียนให้ styleSpec ใช้ตอนสร้าง prompt
    if ("customStyles" in data) {
      const seen = new Set();
      store.data.settings.customStyles = (Array.isArray(data.customStyles) ? data.customStyles : []).map((c) => ({ name: String(c?.name || "").trim().slice(0, 60), render: String(c?.render || "").trim().slice(0, 600) })).filter((c) => c.name && !seen.has(c.name) && seen.add(c.name)).slice(0, 30);
      registerCustomStyles(store.data.settings.customStyles);
    }
    if (store.data.settings.concurrency) store.data.settings.concurrency = Math.min(10, Math.max(1, Number(store.data.settings.concurrency) || 1));
    pushState();
  },

  [MSG.PROJECT_CREATE](ws, data) {
    const p = {
      id: newId("prj"), orderNo: newProjectCode(),
      title: String(data.title || "").trim() || "เรื่องใหม่", kind: data.kind || "viral", platform: data.platform || "tiktok", aspect: data.aspect || "9:16",
      targetSeconds: Number(data.targetSeconds) || 30, shotSeconds: Number(data.shotSeconds) || 8, shotCount: Number(data.shotCount) || 4,
      videoFamily: data.videoFamily || store.data.settings.videoFamily, imageStyle: data.imageStyle || DEFAULT_IMAGE_STYLE, tone: data.tone || "น่ารัก", language: data.language || "th",
      characters: Array.isArray(data.characters) ? data.characters : [], locations: Array.isArray(data.locations) ? data.locations : [], world: String(data.world || ""), synopsis: String(data.synopsis || ""),
      status: "brief", conversationIds: [], planVersion: 0, plan: null, shots: [], final: null, createdAt: nowIso(), updatedAt: nowIso(),
    };
    if (data.plan) applyPlan(p, data.plan);
    if (data.conversationId) {
      p.conversationIds.push(data.conversationId);
      const meta = store.data.chats.find((c) => c.conversationId === data.conversationId);
      if (meta) meta.projectId = p.id;
    }
    store.data.projects.unshift(p);
    log(`สร้างโปรเจกต์ "${p.title}" #${p.orderNo}`, "info", { projectId: p.id });
    activity("project.create", `สร้างโปรเจกต์ "${p.title}"`, { projectId: p.id, page: data.plan ? "project" : "brief" });
    store.saveSoon();
    broadcast(MSG.UI_STATE, snapshot()); // ส่ง state ก่อน project.created เสมอ ไม่งั้น UI เปิดหน้าโปรเจกต์ที่ยังไม่มีใน state
    send(ws, "project.created", { projectId: p.id });
  },

  [MSG.PROJECT_UPDATE](ws, data) {
    const p = findProject(data.projectId);
    const allowed = ["title", "kind", "platform", "aspect", "targetSeconds", "shotSeconds", "shotCount", "videoFamily", "imageStyle", "tone", "characters", "locations", "world", "synopsis", "status", "smoothScenes", "language"];
    for (const key of allowed) if (key in data) p[key] = data[key];
    touch(p);
    pushState();
  },

  [MSG.PROJECT_DELETE](ws, data) {
    const p = findProject(data.projectId);
    store.data.projects = store.data.projects.filter((x) => x.id !== p.id);
    for (const c of store.data.chats) if (c.projectId === p.id) c.projectId = null;
    log(`ลบโปรเจกต์ "${p.title}"`, "warn");
    activity("project.delete", `ลบโปรเจกต์ "${p.title}"`);
    pushState();
  },

  [MSG.CHAT_NEW](ws, data) {
    const meta = newChat({ title: data.title, projectId: data.projectId || null });
    if (data.projectId) {
      const p = findProject(data.projectId);
      p.conversationIds.push(meta.conversationId);
      if (p.status === "brief") p.status = "planning";
      touch(p);
    }
    store.saveSoon();
    broadcast(MSG.UI_STATE, snapshot());
    send(ws, "chat.created", { conversationId: meta.conversationId, projectId: data.projectId || null });
    send(ws, MSG.CHAT_MESSAGES, chats.read(meta.conversationId));
  },

  [MSG.CHAT_OPEN](ws, data) {
    chatMeta(data.conversationId);
    send(ws, MSG.CHAT_MESSAGES, chats.read(data.conversationId));
  },

  [MSG.CHAT_RENAME](ws, data) {
    const m = chatMeta(data.conversationId);
    m.title = String(data.title || "").trim() || m.title;
    pushState();
  },

  [MSG.CHAT_DELETE](ws, data) {
    chatMeta(data.conversationId);
    store.data.chats = store.data.chats.filter((c) => c.conversationId !== data.conversationId);
    for (const p of store.data.projects) p.conversationIds = (p.conversationIds || []).filter((id) => id !== data.conversationId);
    chats.remove(data.conversationId);
    pushState();
  },

  async [MSG.CHAT_SEND](ws, data) {
    const id = data.conversationId;
    const meta = chatMeta(id);
    const text = String(data.text || "").trim();
    if (!text) throw new Error("ข้อความว่าง");
    if (chatJobs.has(id)) throw new Error("ห้องนี้กำลังรอคำตอบอยู่ — กดหยุดก่อนถ้าจะส่งใหม่");
    const doc = chats.read(id);
    const rawAttachments = Array.isArray(data.attachments) ? data.attachments.slice(0, 4) : [];
    const userMsg = { id: newId("m"), role: "user", text, at: nowIso(), attachments: rawAttachments.map((a) => ({ name: String(a.name || "file"), mime: String(a.mime || "") })), fromBrief: data.fromBrief === true };
    doc.messages.push(userMsg);
    if (meta.title === "ห้องใหม่") meta.title = text.slice(0, 40);
    chats.write(id, doc);
    updateChatMeta(id, doc);
    activity("chat.send", `คุยกับ Gemini ในห้อง "${meta.title}": ${text.slice(0, 60)}`, { conversationId: id, projectId: meta.projectId || null, page: meta.projectId ? "project" : "chat" });
    pushState();
    send(ws, MSG.CHAT_MESSAGES, doc);
    const fail = (message, code = "") => {
      userMsg.status = "failed";
      userMsg.error = message;
      chats.write(id, doc);
      log(`Gemini: ${message}`, "error", { conversationId: id, code });
      broadcast(MSG.CHAT_MESSAGES, doc);
      broadcast(MSG.CHAT_DONE, { conversationId: id });
    };
    const ext = registry.status();
    if (!ext.connected || !ext.compatible) return fail(ext.connected ? `Extension ไม่ compatible: ${ext.reason}` : "Extension ยังไม่เชื่อมต่อ — โหลด unpacked จาก extension/ แล้วเปิดแท็บ gemini.google.com", "EXT_UNAVAILABLE");
    const controller = new AbortController();
    chatJobs.set(id, controller);
    const assistantId = newId("m");
    const startedAt = Date.now();
    try {
      // แนบไฟล์: อัปโหลดผ่านแท็บ Gemini ก่อน แล้วเอา fileId ไปใส่ใน request
      const attachments = [];
      for (const a of rawAttachments) {
        if (!String(a.dataUrl || "").startsWith("data:")) continue;
        const up = await registry.command(ACTION.GEMINI_UPLOAD, { name: a.name, mime: a.mime, dataUrl: a.dataUrl }, { timeoutMs: 120_000, signal: controller.signal });
        attachments.push({ fileId: up.fileId, name: up.name, mime: up.mime });
        trace("gemini.upload", true, Date.now() - startedAt, `${up.name} ${up.bytes} bytes`);
      }
      userMsg.attachments = userMsg.attachments.map((a, i) => ({ ...a, fileId: attachments[i]?.fileId || null }));
      let g = validGemini(doc.gemini);
      if (doc.gemini?.cid && !g.cid) log(`ห้อง "${meta.title}" มี id Gemini ที่ไม่ถูกต้อง (${doc.gemini.cid}) — จะเปิดห้อง Gemini ใหม่แล้วผูกใหม่`, "warn", { conversationId: id });
      let lastText = "";
      const generate = () => registry.command(ACTION.GEMINI_GENERATE, { prompt: text, cid: g.cid, rid: g.rid, rcid: g.rcid, attachments, lang: "th" }, {
        timeoutMs: 200_000, signal: controller.signal,
        onProgress: (p) => { if (typeof p.text === "string" && p.text.length > lastText.length) { lastText = p.text; broadcast(MSG.CHAT_CHUNK, { conversationId: id, messageId: assistantId, text: lastText }); } },
      });
      let result;
      try {
        result = await generate();
      } catch (error) {
        const code = error?.code || "";
        // เน็ตสะดุด / extension หลุดชั่วคราว ก่อนที่จะมีข้อความ stream มา → ส่งซ้ำอัตโนมัติ 1 ครั้ง (ถ้ายังไม่ได้ ผู้ใช้กดปุ่ม "ส่งซ้ำ" ได้)
        const transient = !lastText && !controller.signal.aborted && code !== "ABORTED"
          && (["NETWORK", "EXT_TIMEOUT", "EXT_DISCONNECTED", "GEMINI_TIMEOUT"].includes(code) || /network|fetch failed|failed to fetch|timed out|timeout|ECONNRESET|disconnected/i.test(String(error?.message || "")));
        if (transient) {
          log(`ส่งถึง Gemini ไม่สำเร็จ (${String(error.message).slice(0, 100)}) — ลองส่งซ้ำอัตโนมัติอีก 1 ครั้ง`, "warn", { conversationId: id });
          await new Promise((r) => setTimeout(r, 2500));
          if (controller.signal.aborted) throw error;
          result = await generate();
        } else {
          // ห้อง Gemini เดิมใช้ไม่ได้ (ถูกลบใน Gemini / id เสีย) → เปิดห้อง Gemini ใหม่ครั้งเดียว แล้วผูกกับห้องนี้แทน
          if (!g.cid || !["GEMINI_BAD_CONVERSATION", "GEMINI_EMPTY"].includes(code)) throw error;
          log(`ห้อง Gemini ${g.cid} ตอบไม่ได้ (${error.message.slice(0, 120)}) — เปิดห้อง Gemini ใหม่และผูกกับ "${meta.title}"`, "warn", { conversationId: id });
          g = { cid: "", rid: "", rcid: "" };
          result = await generate();
        }
      }
      if (result.debug) { try { const f = path.join(DATA_DIR, "gemini-debug.json"); let arr = []; try { arr = JSON.parse(fs.readFileSync(f, "utf8")); } catch { arr = []; } arr.push({ at: nowIso(), conversationId: id, textLen: String(result.text || "").length, ...result.debug }); fs.writeFileSync(f, JSON.stringify(arr.slice(-20), null, 1)); } catch { /* ignore */ } }
      doc.gemini = validGemini({ cid: result.cid || g.cid, rid: result.rid || g.rid, rcid: result.rcid || g.rcid });
      doc.messages.push({ id: assistantId, role: "assistant", text: String(result.text || ""), at: nowIso() });
      chats.write(id, doc);
      updateChatMeta(id, doc);
      trace("gemini.generate", true, Date.now() - startedAt, `${String(result.text || "").length} ตัวอักษร · ${doc.gemini.cid}`);
      log(`Gemini ตอบแล้ว (${Math.round((Date.now() - startedAt) / 1000)} วิ) ห้อง "${meta.title}"`, "info", { conversationId: id });
      broadcast(MSG.CHAT_MESSAGES, doc);
      broadcast(MSG.CHAT_DONE, { conversationId: id });
      pushState();
      if (result.limited) { providerCache.gemini = { ...(providerCache.gemini || {}), limited: true }; pushState(); }
      // ขอ JSON แผนเรื่องแล้วถูกตัดกลางทาง (Gemini เว็บหยุดเจนแล้วสลับเป็น "เกินความสามารถ" เมื่อคำตอบยาว ~8k ตัวอักษร)
      // → เก็บส่วนหัว + ช็อตที่ครบแล้ว ขอ "ช็อตที่เหลือ" ต่อทีละชุด แล้วรวมเป็นแผนเดียว (ไม่ขอส่งใหม่ทั้งก้อน — จะถูกตัดซ้ำที่เดิม)
      const wantsPlan = /schema|JSON/i.test(text);
      const reply = String(result.text || "");
      if (wantsPlan && !data.__retryJson && !data.__continuePlan && /```json/.test(reply) && !parsePlanFromText(reply).ok) {
        chatJobs.delete(id);
        const merged = await continueTruncatedPlan(ws, id, meta, reply, text);
        if (!merged) {
          log(`คำตอบ JSON แผนเรื่องไม่ครบ/parse ไม่ผ่าน (${reply.length} ตัวอักษร) และกู้ช็อตไม่ได้ — ขอ Gemini ส่งใหม่ให้ครบอัตโนมัติ`, "warn", { conversationId: id });
          return handlers[MSG.CHAT_SEND](ws, { conversationId: id, text: "คำตอบก่อนหน้า JSON ถูกตัด/ไม่ถูกต้อง — ส่งแผนเรื่องทั้งหมดเป็น JSON ใหม่ในบล็อกโค้ดเดียว ให้ครบจบในคำตอบเดียว ห้ามมีข้อความอื่น เขียน visual/motion ให้กระชับ", fromBrief: false, attachments: [], __retryJson: true });
        }
        return { text: merged };
      }
      return { text: reply };
    } catch (error) {
      const code = error?.code || "";
      // หมดเวลาแต่มีข้อความ stream มาแล้ว → เก็บคำตอบที่ได้ไว้ (ระบุว่าอาจไม่สมบูรณ์) ดีกว่าทิ้งทั้งหมด
      if (["EXT_TIMEOUT", "GEMINI_TIMEOUT"].includes(code) && lastText) {
        doc.messages.push({ id: assistantId, role: "assistant", text: lastText, at: nowIso(), partial: true });
        chats.write(id, doc);
        updateChatMeta(id, doc);
        log(`Gemini ส่งคำตอบมาแล้วแต่ไม่ปิดการเชื่อมต่อ — บันทึกคำตอบที่ได้ไว้ (${lastText.length} ตัวอักษร) ห้อง "${meta.title}"`, "warn", { conversationId: id });
        broadcast(MSG.CHAT_MESSAGES, doc);
        broadcast(MSG.CHAT_DONE, { conversationId: id });
        pushState();
        chatJobs.delete(id);
        return;
      }
      if (code === "GEMINI_LIMITED") { providerCache.gemini = { ...(providerCache.gemini || {}), tabReady: true, signedIn: true, limited: true }; pushState(); }
      if (code === "GEMINI_SIGNED_OUT") { providerCache.gemini = { ...(providerCache.gemini || {}), tabReady: true, signedIn: false }; pushState(); }
      trace("gemini.generate", false, Date.now() - startedAt, error.message);
      fail(code === "ABORTED" ? "หยุดโดยผู้ใช้" : error.message, code);
    } finally {
      chatJobs.delete(id);
    }
  },

  // ส่งข้อความที่ล้มเหลวซ้ำ: ถอดข้อความเดิม (สถานะ failed) ออกแล้วส่งใหม่เหมือนพิมพ์อีกครั้ง
  async [MSG.CHAT_RETRY](ws, data) {
    const id = data.conversationId;
    const doc = chats.read(id);
    if (!doc) throw new Error("ไม่พบห้องแชท");
    const m = doc.messages.find((x) => x.id === data.messageId && x.role === "user");
    if (!m) throw new Error("ไม่พบข้อความที่จะส่งซ้ำ");
    if (chatJobs.has(id)) throw new Error("ห้องนี้กำลังรอ Gemini ตอบอยู่ — รอให้เสร็จก่อน");
    doc.messages = doc.messages.filter((x) => x.id !== m.id);
    chats.write(id, doc);
    updateChatMeta(id, doc);
    log(`ส่งซ้ำ: "${String(m.text).slice(0, 40)}"`, "info", { conversationId: id });
    return handlers[MSG.CHAT_SEND](ws, { conversationId: id, text: m.text, fromBrief: m.fromBrief === true, attachments: (m.attachments || []).filter((a) => a.dataUrl) });
  },

  async [MSG.CHAT_STOP](ws, data) {
    const id = data.conversationId;
    const controller = chatJobs.get(id);
    if (!controller) { log("ไม่มีคำขอ Gemini ที่กำลังรอในห้องนี้", "warn", { conversationId: id }); return; }
    controller.abort();
    // บอก extension ให้ abort fetch ในแท็บด้วย (จะได้ไม่เปลืองโควตาต่อ) — jobId ที่ค้างอยู่ตัวล่าสุด
    const pending = [...registry.pending.entries()].find(([, p]) => p.action === ACTION.GEMINI_GENERATE);
    if (pending) registry.command(ACTION.GEMINI_ABORT, { targetJobId: pending[0] }, { timeoutMs: 10_000 }).catch(() => {});
    log("หยุด Gemini แล้ว", "warn", { conversationId: id });
  },

  [MSG.QUICK_PROMPT_ADD](ws, data) {
    const text = String(data.text || "").trim();
    if (!text) throw new Error("ข้อความว่าง");
    store.data.quickPrompts.push({ id: newId("qp"), label: String(data.label || text.slice(0, 24)).trim(), text, custom: true });
    pushState();
  },

  [MSG.QUICK_PROMPT_DELETE](ws, data) {
    store.data.quickPrompts = store.data.quickPrompts.filter((q) => q.id !== data.id || !q.custom);
    pushState();
  },

  [MSG.PLAN_APPLY](ws, data) {
    const p = findProject(data.projectId);
    let plan = data.plan;
    if (!plan && data.messageId && data.conversationId) {
      const doc = chats.read(data.conversationId);
      const msg = doc.messages.find((m) => m.id === data.messageId);
      const parsed = parsePlanFromText(msg?.text || "");
      if (!parsed.ok) throw new Error(parsed.error);
      plan = parsed.plan;
    }
    if (!plan) throw new Error("ไม่มีแผนให้ใช้");
    applyPlan(p, plan);
    log(`ใช้แผน v${p.planVersion} กับ "${p.title}" (${p.shots.length} ช็อต)`, "info", { projectId: p.id });
    activity("plan.apply", `ใช้แผน v${p.planVersion} กับ "${p.title}" (${p.shots.length} ช็อต)`, { projectId: p.id, page: "project", projView: "shots" });
    pushState();
  },

  [MSG.SHOT_UPDATE](ws, data) {
    const p = findProject(data.projectId);
    const s = p.shots.find((x) => x.id === data.shotId);
    if (!s) throw new Error("ไม่พบช็อต");
    for (const key of ["sec", "visual", "motion", "dialogue", "characters", "scene", "speaker", "visual_th", "motion_th", "continuity", "start", "end", "props", "framing", "sound"]) if (key in data) s[key] = key === "sec" ? Number(data[key]) : data[key];
    if (s.status === "done" && ("visual" in data || "motion" in data || "dialogue" in data)) s.status = "draft";
    touch(p);
    pushState();
  },

  [MSG.SHOT_ADD](ws, data) {
    const p = findProject(data.projectId);
    p.shots.push({ id: newId("sh"), n: p.shots.length + 1, sec: p.shotSeconds || 8, visual: "", motion: "", dialogue: "", characters: [], scene: "", status: "draft" });
    renumber(p);
    touch(p);
    pushState();
  },

  [MSG.SHOT_REMOVE](ws, data) {
    const p = findProject(data.projectId);
    p.shots = p.shots.filter((x) => x.id !== data.shotId);
    renumber(p);
    touch(p);
    pushState();
  },

  [MSG.SHOT_MOVE](ws, data) {
    const p = findProject(data.projectId);
    const index = p.shots.findIndex((x) => x.id === data.shotId);
    const target = index + (data.direction === "up" ? -1 : 1);
    if (index === -1 || target < 0 || target >= p.shots.length) return;
    const [item] = p.shots.splice(index, 1);
    p.shots.splice(target, 0, item);
    renumber(p);
    touch(p);
    pushState();
  },

  [MSG.CHARACTER_SAVE](ws, data) {
    let c = store.data.characters.find((x) => x.id === data.id);
    if (!c) {
      c = { id: newId("chr"), createdAt: nowIso(), sheetUrl: null, sheetMediaId: null };
      store.data.characters.push(c);
    }
    for (const key of ["name", "look", "size", "palette", "style", "voice", "referenceUrl"]) if (key in data) c[key] = data[key];
    c.name = String(c.name || "").trim() || "ตัวละครใหม่";
    c.updatedAt = nowIso();
    pushState();
    send(ws, "character.saved", { id: c.id });
  },

  [MSG.CHARACTER_DELETE](ws, data) {
    store.data.characters = store.data.characters.filter((x) => x.id !== data.id);
    pushState();
  },

  "project.characterUse"(ws, data) {
    const p = findProject(data.projectId);
    const source = store.data.characters.find((c) => c.id === data.characterId);
    const target = (p.characters || []).find((c) => c.name === data.targetName);
    if (!source || !target) throw new Error("ไม่พบตัวละครต้นฉบับหรือบทบาทปลายทาง");
    Object.assign(target, { characterId: source.id, libraryName: source.name, look: source.look || target.look || "", size: source.size || target.size || "", palette: source.palette || target.palette || "", voice: source.voice || target.voice || "", style: source.style || target.style || "", sheetUrl: source.sheetUrl || null, sheetFile: source.sheetFile || null, sheetMediaId: source.sheetMediaId || null });
    touch(p); pushState();
  },

  "project.locationUse"(ws, data) {
    const p = findProject(data.projectId);
    const [sourceProjectId, ...keyParts] = String(data.libraryId || "").split("::");
    const sourceProject = store.data.projects.find((x) => x.id === sourceProjectId);
    const source = (sourceProject?.locations || []).find((l) => (l.key || locationKey(l.name)) === keyParts.join("::"));
    const target = (p.locations || []).find((l) => (l.key || locationKey(l.name)) === data.targetKey);
    if (!source || !target) throw new Error("ไม่พบฉากต้นฉบับหรือฉากปลายทาง");
    Object.assign(target, { look: source.look || target.look || "", sourceLocationName: source.name, sourceProjectId, url: source.url || null, file: source.file || null, mediaId: source.mediaId || null });
    touch(p); pushState();
  },

  [MSG.QUEUE_SUBMIT](ws, data) {
    const p = findProject(data.projectId);
    const problems = shotProblems(p);
    if (problems.length) throw new Error(problems[0]);
    p.status = "queued";
    p.runtime = { rooms: 0, retries: 0 };
    touch(p);
    log(`ส่ง "${p.title}" เข้าคิว (${p.shots.length} ช็อต, ประมาณ ${estimateCredits(p.shots, p.videoFamily).total} เครดิต)`, "info", { projectId: p.id });
    activity("queue.submit", `ส่ง "${p.title}" เข้าคิว (${p.shots.length} ช็อต)`, { projectId: p.id, page: "queue" });
    pushState();
  },

  async [MSG.QUEUE_RUN](ws, data) {
    const ext = registry.status();
    if (!ext.connected || !ext.compatible) throw new Error(ext.connected ? `Extension ไม่ compatible: ${ext.reason}` : "Extension ยังไม่เชื่อมต่อ");
    if (!providerCache.flow?.hasSessionCookie) throw new Error("ไม่พบ session ของ Flow — เปิดแท็บ flow.google.com แล้วล็อกอิน จากนั้นกดรีเฟรชสถานะ");
    if (providerCache.flowProbe?.tokenRejected) throw new Error(providerCache.flowProbe.error || "Flow ปฏิเสธบัญชีนี้ — ล็อกอินใหม่ใน flow.google.com");
    // save & start: ค่า "พร้อมกัน N" ที่เลือกไว้ในหน้าคิวถูกส่งมาพร้อมคำสั่งรัน
    if (data.concurrency) { store.data.settings.concurrency = Math.max(1, Math.min(10, Number(data.concurrency) || 1)); store.saveSoon(); }
    const targets = store.data.projects.filter((p) => (data.projectId ? p.id === data.projectId : ["queued", "failed", "stopped"].includes(p.status)));
    if (!targets.length) throw new Error("ไม่มีงานในคิว");
    const aux = targets.find((p) => runner.active.has(`${p.id}#chars`) || runner.active.has(`${p.id}#locs`));
    if (aux) throw new Error(`"${aux.title}" กำลังสร้างตัวละคร/ฉากอยู่ — รอให้เสร็จก่อนแล้วค่อย Run`);
    for (const p of targets) {
      for (const sh of p.shots) { if (sh.status === "failed" || sh.status === "image" || sh.status === "video") sh.status = "queued"; if (sh.status === "draft") sh.status = "queued"; }
      p.status = "queued"; p.error = null;
      runner.enqueue(p);
    }
    log(`Run ${targets.length} โปรเจกต์ · ${store.data.settings.concurrency} lane`, "info");
    activity("queue.run", `Run ${targets.map((p) => `"${p.title}"`).join(", ")}`, { projectId: targets[0]?.id, page: "queue" });
    pushState();
  },

  // Stop = หยุดทุกอย่างทุกกรณี: abort ทุก lane + งานตัวละคร/ฉากที่ค้าง + เคลียร์สถานะที่ค้างจากรอบก่อน (แม้ runner ไม่ได้รันอยู่)
  [MSG.QUEUE_STOP]() {
    let n = runner.stop();
    for (const [key, c] of [...runner.active.entries()]) { if (String(key).includes("#")) { try { c.abort(); } catch { /* ignore */ } n += 1; } }
    let settled = 0;
    for (const p of store.data.projects) {
      const wasLive = ["queued", "generating", "assembling"].includes(p.status);
      settled += settleProject(p, "หยุดโดยผู้ใช้");
      if (wasLive) { p.status = "stopped"; p.error = "หยุดโดยผู้ใช้"; touch(p); settled += 1; }
    }
    log(n || settled ? `Stop: หยุด ${n} งาน · เคลียร์สถานะค้าง ${settled} รายการ` : "Stop: ไม่มีงานที่กำลังรัน", "warn");
    store.saveSoon();
    pushState();
  },

  [MSG.QUEUE_CANCEL](ws, data) {
    const p = findProject(data.projectId);
    runner.stop(p.id);
    p.status = "storyboard"; p.error = null;
    for (const sh of p.shots) if (sh.status !== "done") sh.status = "draft";
    touch(p);
    log(`ยกเลิก "${p.title}" ออกจากคิว`, "warn", { projectId: p.id });
    pushState();
  },

  [MSG.QUEUE_RETRY_SHOT](ws, data) {
    const p = findProject(data.projectId);
    const s = p.shots.find((x) => x.id === data.shotId);
    if (!s) throw new Error("ไม่พบช็อต");
    // เจนใหม่เฉพาะช็อตนี้: ทิ้ง checkpoint ของช็อต แล้วรันโปรเจกต์ (ช็อตที่ done แล้วถูกข้าม)
    s.status = "queued"; s.error = null; s.image = null; s.video = null; s.prepFocus = true;
    p.final = null; p.status = "queued"; p.error = null;
    touch(p);
    runner.enqueue(p);
    log(`เจนใหม่ช็อต ${s.n} ของ "${p.title}"`, "info", { projectId: p.id });
    pushState();
  },

  // Resume: ช็อตที่ค้าง/กำลังรัน/ล้มเหลว → หยุดโปรเจกต์ ทิ้ง checkpoint ของขั้นที่ค้าง เจนช็อตนั้นใหม่ แล้วทำช็อตถัดไปต่อ (ช็อตที่เสร็จแล้วถูกข้าม)
  // ปุ่มหยุดเล็ก ๆ ในหน้าโปรเจกต์: abort งานสร้างตัวละคร/ฉาก และคิวของโปรเจกต์นี้
  // หยุดเฉพาะส่วน: {scope: "chars"|"locs"|"queue"|"all"} หรือ {key: "<projectId>#chars:<ชื่อ>"} = หยุดชิ้นเดียว ชิ้นอื่นทำต่อ
  ["project.stop"](ws, data) {
    const p = findProject(data.projectId);
    const scope = String(data.scope || "all");
    let n = 0; let what = "";
    if (data.key) { if (runner.stopItem(String(data.key))) { n += 1; what = `ชิ้น ${String(data.key).split(":").slice(1).join(":")}`; } }
    else {
      if (scope === "chars" || scope === "all") { const c = runner.active.get(`${p.id}#chars`); if (c) { c.abort(); n += 1; what += "ตัวละคร "; delete p.runtime?.characterStage; } }
      if (scope === "locs" || scope === "all") { const c = runner.active.get(`${p.id}#locs`); if (c) { c.abort(); n += 1; what += "ฉาก "; delete p.runtime?.locationStage; } }
      if ((scope === "queue" || scope === "all") && (runner.active.has(p.id) || runner.queue.some((x) => x.id === p.id))) { runner.stop(p.id); n += 1; what += "คิว "; }
    }
    log(n ? `หยุด ${what.trim()} ของ "${p.title}" แล้ว` : "ไม่มีงานที่กำลังทำในส่วนนี้", "warn", { projectId: p.id });
    pushState();
  },

  ["project.regenLocation"](ws, data) {
    const p = findProject(data.projectId);
    const l = (p.locations || []).find((x) => x.key === data.key);
    if (!l) throw new Error("ไม่พบสถานที่");
    l.file = null; l.url = null; l.mediaId = null; l.roomId = null;
    touch(p);
    log(`ล้างภาพฉากอ้างอิง "${l.name}" — จะสร้างใหม่ตอนเจนรอบหน้า`, "info", { projectId: p.id });
    pushState();
  },

  async [MSG.QUEUE_RESUME_SHOT](ws, data) {
    const p = findProject(data.projectId);
    const s = p.shots.find((x) => x.id === data.shotId);
    if (!s) throw new Error("ไม่พบช็อต");
    const wasRunning = await runner.stopAndWait(p.id);
    if (runner.active.has(p.id)) throw new Error("หยุดงานเดิมไม่ทัน — ลองกดอีกครั้ง");
    const keepImage = !data.full && s.image?.status === "done" && s.image.file && fs.existsSync(s.image.file);
    if (!keepImage) s.image = null;
    s.video = null; s.status = "queued"; s.error = null; s.imageRepolls = 0; s.videoRepolls = 0; s.prepFocus = true; // แถวนี้แสดง animation รอเจนระหว่างเตรียม
    s.videoSeed = Math.floor(Math.random() * 1_000_000); if (!keepImage) s.imageSeed = Math.floor(Math.random() * 1_000_000);
    for (const sh of p.shots) if (["failed", "image", "video", "draft"].includes(sh.status)) sh.status = "queued";
    p.final = null; p.status = "queued"; p.error = null;
    touch(p);
    runner.enqueue(p);
    log(`Resume ช็อต ${s.n} ของ "${p.title}": ${wasRunning ? "หยุดงานที่ค้างแล้ว · " : ""}${keepImage ? "ใช้ภาพ storyboard เดิม เจนวิดีโอใหม่" : "เจนภาพ+วิดีโอใหม่"} แล้วทำช็อตถัดไปต่อ`, "warn", { projectId: p.id });
    activity("queue.run", `Resume ช็อต ${s.n} ของ "${p.title}"`, { projectId: p.id, page: "queue" });
    pushState();
  },

  async [MSG.ASSEMBLE_RUN](ws, data) {
    const p = findProject(data.projectId);
    if (runner.active.has(p.id)) throw new Error("โปรเจกต์นี้กำลังเจน/ประกอบอยู่");
    const controller = new AbortController();
    runner.active.set(p.id, controller);
    const musicName = String(data.musicName || "").trim();
    const music = musicName && /^[^\\/]+$/.test(musicName) && fs.existsSync(path.join(musicDir(), musicName)) ? { file: path.join(musicDir(), musicName), volume: Number(data.musicVolume) || store.data.settings.musicVolume } : null;
    const options = { method: ["auto", "ffmpeg", "flow"].includes(data.method) ? data.method : store.data.settings.assembleMethod, music, exports: Array.isArray(data.exports) ? data.exports.filter((a) => ["9:16", "16:9"].includes(a)) : null };
    pushState();
    try { await runner.assemble(p, controller.signal, options); p.status = "done"; touch(p); log(`ประกอบ "${p.title}" เสร็จ (${p.final.method}) → ${p.final.url}`, "info", { projectId: p.id }); activity("assemble", `ประกอบ "${p.title}" เสร็จ (${p.final.method}${music ? " + เพลง" : ""})`, { projectId: p.id, page: "output" }); }
    catch (error) { p.status = p.shots.every((s) => s.status === "done") ? "failed" : p.status; log(`ประกอบ "${p.title}" ล้มเหลว: ${error.message}`, "error", { projectId: p.id }); throw error; }
    finally { runner.active.delete(p.id); pushState(); }
  },

  "project.openFolder"(ws, data) {
    const p = findProject(data.projectId);
    const dir = path.join(store.data.settings.mediaDir, p.orderNo);
    fs.mkdirSync(dir, { recursive: true });
    spawn("explorer.exe", [dir], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    log(`เปิดโฟลเดอร์ ${dir}`, "info");
  },

  "music.delete"(ws, data) {
    const name = String(data.name || "");
    if (!/^[^\\/]+$/.test(name)) throw new Error("ชื่อไฟล์ไม่ถูกต้อง");
    const file = path.join(musicDir(), name);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    pushState();
  },

  async "project.generateCharacters"(ws, data) {
    const p = findProject(data.projectId);
    if (runner.active.has(p.id)) throw new Error("โปรเจกต์นี้กำลังเจนอยู่ในคิว — รอให้เสร็จก่อน");
    if (runner.active.has(`${p.id}#chars`)) throw new Error("กำลังสร้างตัวละครอยู่แล้ว");
    const ext = registry.status();
    if (!ext.connected || !ext.compatible) throw new Error("Extension ยังไม่เชื่อมต่อ");
    const controller = new AbortController();
    runner.active.set(`${p.id}#chars`, controller);
    // names = เจนใหม่เฉพาะตัวที่เลือก (force), force ไม่มี names = เจนใหม่ทุกตัว, ไม่ force = สร้างเฉพาะตัวที่ยังไม่มี sheet
    const forceNames = new Set(Array.isArray(data.names) && data.names.length ? data.names : (data.force ? (p.characters || []).map((c) => c.name) : []));
    log(forceNames.size ? `เจน character sheet ใหม่: ${[...forceNames].join(", ")} ("${p.title}")…` : `สร้าง character sheet ทุกตัวของ "${p.title}" ใน Flow…`, "info", { projectId: p.id });
    try { const names = await runner.generateProjectCharacters(p, controller.signal, forceNames); touch(p); log(`character sheet พร้อม ${names.length} ตัว: ${names.join(", ")}`, "info", { projectId: p.id }); activity("character.sheet", `สร้างตัวละครของ "${p.title}": ${names.join(", ")}`, { projectId: p.id, page: "project", projView: "shots" }); }
    catch (error) { if (error?.code === "ABORTED" || /ยกเลิก|aborted/i.test(String(error?.message))) { log(`หยุดสร้างตัวละครของ "${p.title}" แล้ว`, "warn", { projectId: p.id }); return; } log(`สร้างตัวละครล้มเหลว: ${error.message}`, "error", { projectId: p.id }); throw error; }
    finally { runner.active.delete(`${p.id}#chars`); delete p.runtime?.characterStage; if (p.runtime) p.runtime.busyItems = (p.runtime.busyItems || []).filter((k) => !k.includes("#chars:")); pushState(); }
  },

  // สร้าง/เจนใหม่ภาพฉากอ้างอิงตอนนี้: {projectId, keys?: [locationKey], force?: boolean}
  // วินิจฉัย: หาว่า API ของ Flow รับความยาวคลิป 4/6 วิ ของ Veo ผ่านฟิลด์ไหน (โมเดล lower priority = 0 เครดิต) — ผลอยู่ใน log
  async "debug.probeVeoDuration"(ws, data) {
    const p = findProject(data.projectId);
    if (runner.active.has(p.id)) throw new Error("โปรเจกต์นี้กำลังเจนอยู่");
    const controller = new AbortController();
    runner.active.set(p.id, controller);
    const signal = controller.signal;
    try {
      const sess = await runner.ensureSession(signal);
      p.runtime = p.runtime || { rooms: 0, retries: 0 };
      if (!p.runtime.flowProjectId) { p.runtime.flowProjectId = await runner.createRoom(p.title, signal); p.runtime.rooms = 1; p.runtime.flowAccount = runner.session?.email || null; }
      const roomId = p.runtime.flowProjectId;
      await registry.command(ACTION.FLOW_ENSURE_TAB, { projectId: roomId, activate: true }, { timeoutMs: 120_000, signal });
      const shot = p.shots.find((s) => s.image?.file && fs.existsSync(s.image.file));
      const file = shot ? shot.image.file : (p.locations || []).find((l) => l.file && fs.existsSync(l.file))?.file;
      if (!file) throw new Error("ต้องมีภาพ storyboard หรือภาพฉากของโปรเจกต์นี้ก่อน");
      const startImageMediaId = await flowClient.uploadImageBytes(sess.accessToken, roomId, fs.readFileSync(file), signal);
      const mode = data.mode === "r2v" ? "r2v" : "i2v";
      const model = data.model || (mode === "r2v" ? "veo_3_1_r2v_lite_low_priority" : "veo_3_1_i2v_lite_low_priority");
      const want = Number(data.seconds) || 4;
      const candidates = Array.isArray(data.candidates) && data.candidates.length ? data.candidates : [
        { name: "durationSeconds", extra: { durationSeconds: want } },
        { name: "videoDurationSeconds", extra: { videoDurationSeconds: want } },
        { name: "durationSec", extra: { durationSec: want } },
        { name: "lengthSeconds", extra: { lengthSeconds: want } },
        { name: "videoLengthSeconds", extra: { videoLengthSeconds: want } },
        { name: "videoLength", extra: { videoLength: want } },
        { name: "numSeconds", extra: { numSeconds: want } },
        { name: "seconds", extra: { seconds: want } },
        { name: "duration", extra: { duration: `${want}s` } },
        { name: "videoDuration", extra: { videoDuration: `VIDEO_DURATION_${want}S` } },
        { name: `model ${model}_${want}s`, extra: {}, model: `${model}_${want}s` },
        { name: `model ${model.replace("_lite", `_${want}s_lite`)}`, extra: {}, model: model.replace("_lite", `_${want}s_lite`) },
        { name: "metadata.durationSeconds", extra: { metadata: { durationSeconds: want } } },
        { name: "top videoDurationSeconds", topExtra: { videoDurationSeconds: want } },
      ];
      const prompt = "The character looks around calmly. Ambient room sound only, no dialogue.";
      const results = [];
      for (const c of candidates) {
        if (signal.aborted) break;
        const token = await runner.mint(flowClient.RECAPTCHA_ACTION_VIDEO, roomId, signal);
        const r = await flowClient.probeI2V({ accessToken: sess.accessToken, projectId: roomId, recaptchaToken: token, prompt, videoModel: c.model || model, aspect: p.aspect === "16:9" ? "landscape" : "portrait", startImageMediaId, extra: c.extra || {}, topExtra: c.topExtra || {}, mode, signal });
        log(`probe ${c.name}: ${r.ok ? "ACCEPTED " + r.pendingMediaName : `ปฏิเสธ ${r.http || ""} ${r.detail}`}`, r.ok ? "info" : "warn", { projectId: p.id });
        results.push({ name: c.name, ...r });
        if (r.ok && data.measure !== false) {
          try {
            const done = await flowClient.waitForVideo({ accessToken: sess.accessToken, cookieHeader: sess.cookieHeader, projectId: roomId, checkpoint: { pendingMediaName: r.pendingMediaName }, signal });
            const dl = await flowClient.downloadMedia(done.url, "video", signal);
            const secs = flowClient.mp4DurationSeconds(dl.bytes);
            log(`probe ${c.name}: วิดีโอเสร็จ ยาว ${secs?.toFixed?.(1)} วิ (ขอ ${want})`, "info", { projectId: p.id });
            results.at(-1).seconds = secs;
            if (secs && Math.abs(secs - want) < 1.2) { log(`✅ ฟิลด์ความยาวของ Veo คือ "${c.name}"`, "info", { projectId: p.id }); break; }
          } catch (e) { log(`probe ${c.name}: รอผลไม่สำเร็จ ${e.message}`, "warn", { projectId: p.id }); }
        }
      }
      send(ws, "debug.probeResult", { results });
      return results;
    } finally { runner.active.delete(p.id); pushState(); }
  },

  async "project.generateLocations"(ws, data) {
    const p = findProject(data.projectId);
    if (runner.active.has(p.id)) throw new Error("โปรเจกต์นี้กำลังเจนอยู่ในคิว — รอให้เสร็จก่อน");
    if (runner.active.has(`${p.id}#locs`)) throw new Error("กำลังสร้างฉากอยู่แล้ว");
    const ext = registry.status();
    if (!ext.connected || !ext.compatible) throw new Error("Extension ยังไม่เชื่อมต่อ");
    const keys = Array.isArray(data.keys) && data.keys.length ? data.keys : null;
    const controller = new AbortController();
    runner.active.set(`${p.id}#locs`, controller);
    log(keys ? `เจนภาพฉากอ้างอิง${data.force ? "ใหม่" : ""}: ${keys.length} สถานที่ ("${p.title}")…` : `สร้างภาพฉากอ้างอิงทุกสถานที่ของ "${p.title}" ใน Flow…`, "info", { projectId: p.id });
    try { const done = await runner.generateProjectLocations(p, controller.signal, { keys, force: data.force === true }); touch(p); log(`ภาพฉากอ้างอิงพร้อม ${done.length} สถานที่`, "info", { projectId: p.id }); activity("character.sheet", `สร้างฉากของ "${p.title}": ${done.length} สถานที่`, { projectId: p.id, page: "project", projView: "shots" }); }
    catch (error) { if (error?.code === "ABORTED" || /ยกเลิก|aborted/i.test(String(error?.message))) { log(`หยุดสร้างฉากของ "${p.title}" แล้ว`, "warn", { projectId: p.id }); return; } log(`สร้างฉากล้มเหลว: ${error.message}`, "error", { projectId: p.id }); throw error; }
    finally { runner.active.delete(`${p.id}#locs`); delete p.runtime?.locationStage; if (p.runtime) p.runtime.busyItems = (p.runtime.busyItems || []).filter((k) => !k.includes("#locs:")); pushState(); }
  },

  async "character.generateSheet"(ws, data) {
    const c = store.data.characters.find((x) => x.id === data.id);
    if (!c) throw new Error("ไม่พบตัวละคร");
    const ext = registry.status();
    if (!ext.connected || !ext.compatible) throw new Error("Extension ยังไม่เชื่อมต่อ");
    log(`เจน character sheet "${c.name}" ด้วย Flow (NARWHAL 3:4)…`, "info");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10 * 60_000);
    try {
      const r = await runner.generateCharacterSheet(c, controller.signal);
      Object.assign(c, r, { updatedAt: nowIso() });
      log(`character sheet "${c.name}" เสร็จ → ${r.sheetUrl}`, "info");
      activity("character.sheet", `สร้าง character sheet "${c.name}"`, { page: "characters" });
      pushState();
      send(ws, "character.saved", { id: c.id });
    } finally { clearTimeout(timer); }
  },

  async [MSG.PROVIDER_OPEN_TAB](ws, data) {
    const action = data.provider === "flow" ? ACTION.FLOW_ENSURE_TAB : ACTION.GEMINI_ENSURE_TAB;
    await registry.command(action, {}, { timeoutMs: 60_000 });
    log(`เปิด/โฟกัสแท็บ ${data.provider} แล้ว`, "info");
    await pollProviders("openTab");
  },

  async [MSG.PROVIDER_REFRESH]() {
    await pollProviders("manual");
  },

  // ปุ่ม "เชื่อมต่ออีกครั้ง": เปิด/รีโหลดแท็บ labs.google/fx + flow.google.com (ขึ้นหน้า) + gemini.google.com/app → harvest ใหม่ → ตรวจสถานะ
  async [MSG.PROVIDER_CONNECT_ALL](ws, data) {
    const ext = registry.status();
    if (!ext.connected || !ext.compatible) throw new Error(ext.connected ? `Extension ไม่ compatible: ${ext.reason}` : "Extension ยังไม่เชื่อมต่อ — โหลด unpacked จาก extension/ แล้ว Reload");
    log("เชื่อมต่ออีกครั้ง: เปิด labs.google/fx · flow.google.com · gemini.google.com/app", "info");
    const r = await registry.command(ACTION.PROVIDER_OPEN_ALL, { activate: data.activate !== false, reload: true }, { timeoutMs: 120_000 });
    runner.session = null; // บังคับ harvest cookie ใหม่หลังรีโหลดหน้า
    providerCache.flowProbe = null;
    await pollProviders("connectAll");
    const f = providerStatus().flow;
    log(f.sessionState === "authenticated" ? `Flow พร้อม (${f.email || "?"})` : `Flow ยังไม่พร้อม: ${f.probeError || f.sessionState} — ล็อกอินในแท็บ flow.google.com ที่เปิดให้ แล้วกดเชื่อมต่ออีกครั้ง`, f.sessionState === "authenticated" ? "info" : "warn");
    send(ws, "provider.connected", { ...r, flow: f, gemini: providerStatus().gemini });
  },

  [MSG.LOG_CLEAR]() {
    logs.length = 0;
    pushState();
  },

  // ตรวจ JSON แผนจากข้อความ (ใช้ตอน UI แสดงการ์ด "ตรวจพบแผนเรื่อง")
  "plan.detect"(ws, data) {
    const parsed = parsePlanFromText(data.text || "");
    send(ws, "plan.detected", { messageId: data.messageId, ...parsed });
  },

  "brief.prompt"(ws, data) {
    const p = findProject(data.projectId);
    send(ws, "brief.prompt", { projectId: p.id, text: buildBriefPrompt(p) });
  },

  "shot.prompts"(ws, data) {
    const p = findProject(data.projectId);
    const s = p.shots.find((x) => x.id === data.shotId);
    if (!s) throw new Error("ไม่พบช็อต");
    const model = resolveShotModel(p.videoFamily, s.sec, p.videoMode || store.data.settings.videoMode || "i2v");
    send(ws, "shot.prompts", { projectId: p.id, shotId: s.id, ...buildShotPrompts(p, s, { mode: model.mode }), model });
  },
};

function applyPlan(p, plan) {
  p.plan = { logline: plan.logline, kind: plan.kind, structure: plan.structure || [] };
  p.planVersion = (p.planVersion || 0) + 1;
  p.shots = plan.shots.map((s, i) => ({ id: newId("sh"), n: i + 1, sec: s.sec, visual: s.visual, motion: s.motion, dialogue: s.dialogue, speaker: s.speaker || (s.characters?.[0] || ""), characters: s.characters, scene: s.scene, visual_th: s.visual_th || "", motion_th: s.motion_th || "", continuity: s.continuity || "", start: s.start || "", end: s.end || "", props: s.props || [], framing: s.framing || "", sound: s.sound || "", status: "draft" }));
  p.shotCount = p.shots.length;
  p.targetSeconds = p.shots.reduce((sum, s) => sum + (Number(s.sec) || 0), 0);
  if (p.shots.length) p.shotSeconds = Number(p.shots[0].sec) || p.shotSeconds || 8;
  // รวมตัวละคร: ของเดิม + ที่แผนบอก + ที่ถูกอ้างในช็อต (ทุกตัวจะถูกสร้าง sheet ก่อนเจน)
  const byName = new Map((p.characters || []).filter((c) => c?.name).map((c) => [c.name, c]));
  for (const c of plan.characters || []) { if (!c?.name) continue; const prev = byName.get(c.name); if (prev) { if (!prev.look && c.look) prev.look = c.look; if (c.size) prev.size = c.size; if (c.palette) prev.palette = c.palette; if (!prev.voice && c.voice) prev.voice = c.voice; } else byName.set(c.name, { characterId: null, name: c.name, look: c.look || "", size: c.size || "", palette: c.palette || "", voice: c.voice || "" }); }
  for (const sh of p.shots) for (const n of sh.characters || []) if (n && !byName.has(n)) byName.set(n, { characterId: null, name: n, look: "", voice: "" });
  p.characters = [...byName.values()];
  // สถานที่: ของแผน + เก็บภาพฉากอ้างอิงเดิมไว้ถ้า scene ยังถูกใช้ (key เดียวกัน)
  const prevLoc = new Map((p.locations || []).map((l) => [l.key, l]));
  const locs = [];
  for (const l of plan.locations || []) { const key = locationKey(l.name); if (!key || locs.some((x) => x.key === key)) continue; const prev = prevLoc.get(key); locs.push({ ...(prev || {}), key, name: l.name, look: l.look || prev?.look || "" }); }
  for (const [key, prev] of prevLoc) if (!locs.some((x) => x.key === key) && p.shots.some((s) => locationKey(s.scene) === key)) locs.push(prev);
  p.locations = locs;
  // props (set piece): ของแผน + เก็บภาพอ้างอิงเดิมไว้ถ้า key เดิม
  const prevProp = new Map((p.props || []).map((x) => [x.key, x]));
  const props = [];
  for (const x of plan.props || []) { const key = propKey(x.name); if (!key || props.some((y) => y.key === key)) continue; const prev = prevProp.get(key); props.push({ ...(prev || {}), key, name: x.name, look: x.look || prev?.look || "", palette: x.palette || prev?.palette || "", size: x.size || prev?.size || "", scene: x.scene || prev?.scene || "" }); }
  p.props = props;
  if (p.status === "brief" || p.status === "planning") p.status = "storyboard";
  touch(p);
}

// ขอช็อตที่เหลือต่อจาก Gemini จนครบ แล้วบันทึกแผนที่รวมแล้วเป็นข้อความ assistant ใหม่ (การ์ด "สร้างเรื่องจากแผนนี้" ใช้ JSON ล่าสุดในห้อง)
async function continueTruncatedPlan(ws, id, meta, reply, requestText) {
  const salvage = salvagePlanText(reply);
  if (!salvage) return null;
  const head = salvage.head;
  let shots = salvage.shots;
  const expected = expectedShotCount(head, requestText);
  log(`แผนถูกตัดหลังช็อต ${salvage.lastN} (ได้ ${shots.length}/${expected || "?"} ช็อต) — ขอช็อตที่เหลือต่อจาก Gemini`, "warn", { conversationId: id });
  for (let round = 0; round < 8; round += 1) {
    if (expected && shots.length >= expected) break;
    const fromN = Math.max(...shots.map((s) => Number(s.n) || 0)) + 1;
    const toN = expected ? Math.min(expected, fromN + 3) : 0; // ทีละ ≤ 4 ช็อต ให้สั้นพอไม่ถูกตัดอีก
    const r = await handlers[MSG.CHAT_SEND](ws, { conversationId: id, text: continuePlanPrompt(fromN, toN), fromBrief: false, attachments: [], __continuePlan: true });
    const more = extractShotsFromText(r?.text || "").map((s, i) => ({ ...s, n: Number(s.n) || fromN + i })).filter((s) => s.n >= fromN);
    if (!more.length) { log(`Gemini ไม่ส่งช็อตต่อ (รอบ ${round + 1}) — ใช้เท่าที่มี`, "warn", { conversationId: id }); break; }
    shots = shots.concat(more);
    if (!expected && more.length < 4) break; // ไม่รู้จำนวน: ส่งมาน้อยกว่าที่ขอ = จบแล้ว
  }
  const check = mergePlanParts(head, shots);
  if (!check.ok) { log(`รวมแผนไม่ผ่าน schema: ${check.error}`, "warn", { conversationId: id }); return null; }
  const doc = chats.read(id);
  if (!doc) return null;
  const json = JSON.stringify({ ...head, shots: check.plan.shots }, null, 1);
  const textOut = `(ระบบรวมแผนจากคำตอบที่ถูกตัด — ${check.plan.shots.length} ช็อต)\n\`\`\`json\n${json}\n\`\`\``;
  doc.messages.push({ id: newId("m"), role: "assistant", text: textOut, at: nowIso(), merged: true });
  chats.write(id, doc);
  updateChatMeta(id, doc);
  broadcast(MSG.CHAT_MESSAGES, doc);
  broadcast(MSG.CHAT_DONE, { conversationId: id });
  log(`รวมแผนครบ ${check.plan.shots.length} ช็อตแล้ว ห้อง "${meta.title}"`, "info", { conversationId: id });
  return textOut;
}

function shotProblems(p) {
  const out = [];
  if (!p.shots.length) out.push("ยังไม่มีช็อต");
  for (const s of p.shots) {
    const words = countThaiWords(s.dialogue);
    const lim = dialogueLimits(shotSeconds(p.videoFamily, s.sec));
    if (words > lim.block) out.push(`ช็อต ${s.n}: บทพูด ${words} คำ เกิน ${lim.block} (บล็อกส่งคิว)`);
    if (!s.visual) out.push(`ช็อต ${s.n}: ไม่มี visual`);
    if (!String(s.start || "").trim() || !String(s.end || "").trim()) out.push(`ช็อต ${s.n}: ไม่มี start/end (ตำแหน่งตัวละครในเฟรมแรก/สุดท้าย) — กด "ทำให้ดูรู้เรื่อง" หรือพิมพ์ในตาราง`);
  }
  // ตัวละครที่ไม่มีขนาดจริง/สีเจาะจง = ย่อ-ขยาย/เปลี่ยนสีทุกช็อต (0143/0144/0147) → บล็อกจนกว่าจะกรอก (หน้า Brief → แก้ Brief)
  for (const c of p.characters || []) {
    if (!c?.name) continue;
    if (!String(c.size || "").trim()) out.push(`ตัวละคร "${c.name}": ไม่มีขนาดจริง (size) — กรอกในหน้า Brief`);
    if (!String(c.palette || "").trim()) out.push(`ตัวละคร "${c.name}": ไม่มีสีเจาะจง (palette) — กรอกในหน้า Brief`);
  }
  return out;
}

function countThaiWords(text) {
  const t = String(text || "").trim();
  if (!t) return 0;
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const seg = new Intl.Segmenter("th", { granularity: "word" });
    let n = 0;
    for (const s of seg.segment(t)) if (s.isWordLike) n += 1;
    return n;
  }
  return t.split(/\s+/).length;
}

// ------------------------------------------------------------------ HTTP
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".ico": "image/x-icon", ".srt": "text/plain; charset=utf-8", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav" };

function serveFile(res, file, cacheable = false) {
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": cacheable ? "public, max-age=3600" : "no-store" });
    fs.createReadStream(file).pipe(res);
  });
}

// /media/<category>/<file> รองรับ HTTP Range (ไม่งั้น <video> seek ไม่ได้ — กติกาจาก ref1)
function serveMedia(req, res, rel) {
  const safe = rel.split("/").map(decodeURIComponent);
  if (safe.some((s) => !/^[\p{L}\p{N}][\p{L}\p{N} _.()-]*$/u.test(s) || s.includes(".."))) { res.writeHead(400); res.end(); return; }
  const file = path.join(store.data.settings.mediaDir, ...safe);
  if (!file.startsWith(path.resolve(store.data.settings.mediaDir))) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404); res.end(); return; }
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      if (start > end || start >= stat.size) { res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }); res.end(); return; }
      res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1, "Accept-Ranges": "bytes" });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Accept-Ranges": "bytes" });
    fs.createReadStream(file).pipe(res);
  });
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const p = url.pathname;
  if (p === "/api/health") return json(res, 200, { service: SERVICE, protocolVersion: PROTOCOL_VERSION, version: VERSION, status: "ok", port: listeningPort, extensionVersion: EXTENSION_VERSION, extensionVersionMinimum: EXTENSION_VERSION_MIN });
  if (p === "/api/extension/status") return json(res, 200, { ok: true, data: providerStatus().extension });
  if (p === "/api/flow/account-status") return json(res, 200, { ok: true, data: providerStatus().flow });
  if (p === "/api/gemini/status") return json(res, 200, { ok: true, data: providerStatus().gemini });
  if (p === "/api/state") return json(res, 200, { ok: true, data: snapshot() });
  if (p === "/api/music" && req.method === "PUT") {
    // อัปโหลดเพลงประกอบ: body = ไฟล์ดิบ, ?name=<ชื่อไฟล์> — เก็บที่ <media>/music/
    const name = String(url.searchParams.get("name") || "").replace(/[^\p{L}\p{N} _.()-]/gu, "_").slice(0, 120);
    if (!/\.(mp3|m4a|aac|wav|ogg)$/i.test(name)) return json(res, 400, { ok: false, error: "รองรับ mp3 / m4a / aac / wav / ogg" });
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > 60 * 1024 * 1024) { req.destroy(); } else chunks.push(c); });
    req.on("end", () => { fs.writeFileSync(path.join(musicDir(), name), Buffer.concat(chunks)); log(`เพิ่มเพลงประกอบ ${name} (${Math.round(size / 1024)} KB)`, "info"); pushState(); json(res, 200, { ok: true, data: { name, bytes: size } }); });
    return;
  }
  if (p.startsWith("/media/")) return serveMedia(req, res, p.slice("/media/".length));
  if (p.startsWith("/shared/")) {
    const file = path.join(SHARED_DIR, path.normalize(p.slice("/shared/".length)));
    if (!file.startsWith(SHARED_DIR)) { res.writeHead(403); res.end(); return; }
    return serveFile(res, file);
  }
  const rel = p === "/" ? "index.html" : path.normalize(p.slice(1));
  const file = path.join(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR)) { res.writeHead(403); res.end(); return; }
  return serveFile(res, file);
});

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const origin = String(req.headers.origin || "");
  if (url.pathname === "/ws/extension") {
    // รับเฉพาะ extension (origin chrome-extension://…) หรือ client ในเครื่องที่ไม่มี origin (fake-extension / เทสต์)
    if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
    const ext = acceptUpgrade(req, socket, head);
    if (ext) registry.attach(ext, origin);
    return;
  }
  if (url.pathname !== "/ws/ui") { socket.destroy(); return; }
  if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
  const ws = acceptUpgrade(req, socket, head);
  if (!ws) return;
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  ws.on("message", async (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const handler = handlers[msg?.type];
    if (!handler) { send(ws, MSG.ERROR, { message: `ไม่รู้จักคำสั่ง ${msg?.type}` }); return; }
    const startedAt = Date.now();
    try {
      await handler(ws, msg.data || {});
      trace(`ui ${msg.type}`, true, Date.now() - startedAt);
    } catch (error) {
      const message = error?.message || String(error);
      send(ws, MSG.ERROR, { type: msg.type, message });
      log(`${msg.type}: ${message}`, "error", { type: msg.type });
    }
  });
  send(ws, MSG.UI_STATE, snapshot());
});

const heartbeat = setInterval(() => { for (const ws of clients) ws.ping(); }, 15_000);
heartbeat.unref();

// ------------------------------------------------------------------ listen (เลื่อนพอร์ตถ้าชน)
let listeningPort = Number(process.env.PORT) || DEFAULT_PORT;
// ห้ามรัน bridge ซ้อนกันบน data/ เดียวกัน (สองตัวจะเขียนทับกัน → ข้อมูลหาย) — ถ้าพอร์ตชนและตัวที่ครองพอร์ตเป็น bridge ของเรา ให้ออก
async function isOurBridge(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }); const j = await r.json(); return j?.service === SERVICE; } catch { return false; }
}
function listen(port, attempt = 0) {
  server.once("error", async (error) => {
    if (error.code === "EADDRINUSE" && attempt < PORT_SCAN_SPAN) {
      if (await isOurBridge(port)) { console.error(`BMKODE STORY bridge รันอยู่แล้วที่พอร์ต ${port} — ใช้ตัวนั้น (ไม่เปิดซ้ำเพื่อกันข้อมูลทับกัน)`); process.exit(3); }
      listen(port + 1, attempt + 1); return;
    }
    console.error("เปิดพอร์ตไม่ได้:", error.message);
    process.exit(1);
  });
  server.listen(port, "127.0.0.1", () => {
    listeningPort = port;
    runner.mediaBaseUrl = `http://127.0.0.1:${port}`;
    runner.mediaDir = store.data.settings.mediaDir;
    seedIfEmpty();
    restoreCharacterSheets();
    reconcileMissingMedia();
    reconcileInterrupted();
    // ค่าเริ่มต้นการยิงพร้อมกันลดเหลือ 3 (ยิง 10 พร้อมกันทำให้ reCAPTCHA ปฏิเสธ) — ค่าเดิม 10/4 ที่บันทึกไว้ให้ปรับตาม
    if (Number(store.data.settings.parallelImages) === 10) store.data.settings.parallelImages = 3;
    if (Number(store.data.settings.parallelVideos) === 4) store.data.settings.parallelVideos = 3;
    // ปุ่มด่วนมาตรฐานอัปเดตตามโค้ดเสมอ (ของที่ผู้ใช้เพิ่มเอง custom คงไว้)
    store.data.quickPrompts = [...QUICK_PROMPTS_DEFAULT, ...(store.data.quickPrompts || []).filter((q) => q.custom)];
    // เติม geminiCid ให้ห้องเก่า (และเคลียร์ id ที่ไม่ใช่ของ Gemini จริง เช่นจากตัวปลอม)
    for (const m of store.data.chats) { try { const doc = chats.read(m.conversationId); const g = validGemini(doc.gemini); if ((doc.gemini?.cid || "") !== g.cid) { doc.gemini = g; chats.write(m.conversationId, doc); } m.geminiCid = g.cid || null; } catch { /* ข้าม */ } }
    store.saveSoon();
    scheduleProviderPoll();
    console.log(`BMKODE STORY bridge v${VERSION} → http://127.0.0.1:${port}  (data: ${DATA_DIR})`);
    log(`bridge เริ่มทำงานที่พอร์ต ${port}`, "info");
  });
}
listen(listeningPort);
