// BMKODE STORY wire protocol — web UI <-> bridge <-> extension
//
// ไฟล์นี้ import ได้ทั้งจาก Node (server/) และจากเบราว์เซอร์ (web/ ผ่าน /shared/protocol.mjs)
// สำเนาสำหรับ extension อยู่ที่ extension/src/lib/protocol.js (extension import นอกโฟลเดอร์ตัวเองไม่ได้)
// **แก้ไฟล์ไหนต้องแก้อีกไฟล์ด้วย** (กติกาเดียวกับ ref1/ref2)

export const PROTOCOL_VERSION = 1;
export const SERVICE = "bmkode-story";

// version ของ extension ที่ bridge ยอมรับเป็น "ช่วง" ไม่ใช่เท่ากันเป๊ะ (กับดัก ref1 §4.2)
// bump EXTENSION_VERSION ทุกครั้งที่แก้ extension/ และขยับ manifest.json ให้ตรง
export const EXTENSION_VERSION = "0.3.5"; // 0.3.5 ตรวจ session ที่ labs.google/fx ก่อนเปิดแอป Flow และแจ้งให้ล็อกอินเมื่อยังไม่มี
export const EXTENSION_VERSION_MIN = "0.3.2"; // 0.3.0 เพิ่ม flow.image.* (อัปโหลด/เจนภาพผ่าน batchexecute ในแท็บ 17/9/2569) — ตัวเก่าเจนภาพไม่ได้แล้ว จึงบังคับอัปเดต

// bridge ฟัง loopback เท่านั้น เลื่อนพอร์ตขึ้นจนกว่าจะว่าง; extension สแกนช่วงเดียวกัน
export const DEFAULT_PORT = 26262;
export const PORT_SCAN_SPAN = 20;

export const MSG = Object.freeze({
  // web UI -> bridge
  UI_HELLO: "ui.hello",
  SETTINGS_UPDATE: "settings.update",
  PROJECT_CREATE: "project.create",
  PROJECT_UPDATE: "project.update",
  PROJECT_DELETE: "project.delete",
  CHAT_NEW: "chat.new",
  CHAT_OPEN: "chat.open",
  CHAT_SEND: "chat.send",
  CHAT_STOP: "chat.stop",
  CHAT_RETRY: "chat.retry",       // ส่งข้อความที่ล้มเหลวซ้ำ {conversationId, messageId}
  CHAT_RENAME: "chat.rename",
  CHAT_DELETE: "chat.delete",
  QUICK_PROMPT_ADD: "quickPrompt.add",
  QUICK_PROMPT_DELETE: "quickPrompt.delete",
  PLAN_APPLY: "plan.apply",
  SHOT_UPDATE: "shot.update",
  SHOT_ADD: "shot.add",
  SHOT_REMOVE: "shot.remove",
  SHOT_MOVE: "shot.move",
  CHARACTER_SAVE: "character.save",
  CHARACTER_DELETE: "character.delete",
  QUEUE_SUBMIT: "queue.submit",
  QUEUE_RUN: "queue.run",
  QUEUE_STOP: "queue.stop",
  QUEUE_CANCEL: "queue.cancel",
  QUEUE_RETRY_SHOT: "queue.retryShot",
  QUEUE_RESUME_SHOT: "queue.resumeShot", // ช็อตค้าง/กำลังรัน → ทิ้งงานเดิม เจนช็อตนี้ใหม่ แล้วทำช็อตถัดไปต่อ {projectId, shotId, full?}
  ASSEMBLE_RUN: "assemble.run",
  PROVIDER_OPEN_TAB: "provider.openTab",
  PROVIDER_REFRESH: "provider.refresh",
  PROVIDER_CONNECT_ALL: "provider.connectAll", // ปุ่ม "เชื่อมต่ออีกครั้ง": เปิด 3 ลิงก์ + harvest ใหม่ + ตรวจสถานะ
  LOG_CLEAR: "log.clear",
  UI_REMEMBER: "ui.remember",     // UI → bridge: จำสถานะหน้าจอ (หน้า/โปรเจกต์/ห้อง/ขั้น/ร่างข้อความ) ไว้ข้ามการเปิดแอป
  ACTIVITY_CLEAR: "activity.clear",

  // bridge -> web UI
  UI_STATE: "ui.state",           // snapshot ทั้งก้อน
  CHAT_MESSAGES: "chat.messages", // ประวัติของห้องที่ขอเปิด
  CHAT_CHUNK: "chat.chunk",       // stream ข้อความ Gemini ทีละส่วน
  CHAT_DONE: "chat.done",
  LOG: "log",
  JOB_PROGRESS: "job.progress",
  QUEUE_COUNTDOWN: "queue.countdown",
  ERROR: "error",

  // extension -> bridge
  EXT_HELLO: "ext.hello",       // ทุกครั้งที่ต่อ/ต่อใหม่: installId, version, protocol, capabilities
  EXT_STATUS: "ext.status",     // สถานะแท็บ provider (ไม่บังคับ)
  EXT_PROGRESS: "ext.progress", // ความคืบหน้าของ command (stream)
  EXT_RESULT: "ext.result",     // ผลสำเร็จของ command (correlate ด้วย jobId)
  EXT_ERROR: "ext.error",       // command ล้มเหลว
  EXT_PONG: "ext.pong",
  EXT_CAPTURE: "ext.capture",   // คำขอจริงที่หน้า Flow ยิง (ดักไว้เพื่อดูรูปแบบ) {url, status, body, page}

  // bridge -> extension
  COMMAND: "ext.command",
  EXT_PING: "ext.ping",
});

// action ใน ext.command — extension ทำได้เฉพาะรายการนี้ (allowlist)
export const ACTION = Object.freeze({
  PING: "ping",
  STATUS: "status",                      // ภาพรวมแท็บทุก provider
  GEMINI_STATUS: "gemini.status",        // แท็บพร้อม? ล็อกอิน? ชนขีดจำกัด?
  GEMINI_ENSURE_TAB: "gemini.ensureTab",
  GEMINI_GENERATE: "gemini.generate",    // {prompt, cid, rid, rcid, attachments[]} -> stream + {text,cid,rid,rcid}
  GEMINI_ABORT: "gemini.abort",          // {jobId ของ generate ที่จะหยุด}
  GEMINI_UPLOAD: "gemini.upload",        // {name, mime, dataUrl} -> {fileId, name, mime}
  FLOW_STATUS: "flow.status",            // มีแท็บ flow.google.com ที่ล็อกอินไหม
  FLOW_ENSURE_TAB: "flow.ensureTab",     // {projectId?} → park แท็บบนหน้า project (grecaptcha อยู่เฉพาะหน้า project)
  FLOW_HARVEST_COOKIES: "flow.harvestCookies", // → { cookieHeader } (เฉพาะชื่อ cookie ที่ allowlist; ไม่เก็บลง storage)
  FLOW_MINT_CAPTCHA: "flow.mintCaptcha", // {captchaAction, projectId} → { token } ผ่าน grecaptcha.enterprise ในแท็บจริง
  FLOW_REFRESH_CAPTCHA: "flow.refreshCaptcha",
  FLOW_VIDEO_SUBMIT: "flow.video.submit",   // {mode, prompt, model, aspect, imageMediaId|imageMediaIds, crop, projectId} → mint VIDEO_GENERATION แล้วยิง batchexecute ในแท็บ Flow → { mediaId }
  FLOW_VIDEO_POLL: "flow.video.poll",       // {mediaIds} → { items: [{mediaId, status, error, videoUrl}] } (jwpduf)
  FLOW_MEDIA_URL: "flow.media.url",         // {mediaId} → { videoUrl, imageUrl, status } (as29s)
  FLOW_IMAGE_UPLOAD: "flow.image.upload",   // {projectId, base64, mime} → mint UPLOAD_IMAGE แล้ว maseQ ในแท็บ → { mediaId, size }
  FLOW_IMAGE_GENERATE: "flow.image.generate", // {projectId, prompt, model, aspect, referenceMediaIds, seed} → mint IMAGE_GENERATION แล้ว ogiZ0b → { mediaId, url, seed }
  FLOW_PROJECT_CREATE: "flow.project.create", // {title} → jHPbke ในแท็บ Flow → { projectId } (tRPC createProject ตอบ 404 ตั้งแต่ 17/9/2569)
  PROVIDER_OPEN_ALL: "provider.openAll",     // {activate} → เปิด/ปลุกแท็บ gemini.google.com/app, labs.google/fx, flow.google.com (ต่ออายุ session) // {projectId} → bounce แท็บเพื่อ reset context ของ grecaptcha (serialize)
});

export const EXTENSION_CAPABILITIES = Object.freeze([
  ACTION.PING, ACTION.STATUS, ACTION.GEMINI_STATUS, ACTION.GEMINI_ENSURE_TAB, ACTION.GEMINI_GENERATE,
  ACTION.GEMINI_ABORT, ACTION.GEMINI_UPLOAD, ACTION.FLOW_STATUS, ACTION.FLOW_ENSURE_TAB,
  ACTION.FLOW_HARVEST_COOKIES, ACTION.FLOW_MINT_CAPTCHA, ACTION.FLOW_REFRESH_CAPTCHA, ACTION.PROVIDER_OPEN_ALL,
  ACTION.FLOW_VIDEO_SUBMIT, ACTION.FLOW_VIDEO_POLL, ACTION.FLOW_MEDIA_URL, ACTION.FLOW_IMAGE_UPLOAD, ACTION.FLOW_IMAGE_GENERATE, ACTION.FLOW_PROJECT_CREATE,
]);

export const PROJECT_STATUS = Object.freeze([
  "brief", "planning", "storyboard", "queued", "generating", "assembling", "done", "failed", "stopped",
]);

export const JOB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const MAX_FRAME_BYTES = 4 * 1024 * 1024;

export function envelope(type, data = {}, id = "") {
  return { v: PROTOCOL_VERSION, service: SERVICE, type, id, data };
}

export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function versionInRange(version, minimum = EXTENSION_VERSION_MIN, maximum = EXTENSION_VERSION) {
  if (!/^\d+(?:\.\d+)*$/.test(String(version || ""))) return false;
  return compareVersions(version, minimum) >= 0 && compareVersions(version, maximum) <= 0;
}
