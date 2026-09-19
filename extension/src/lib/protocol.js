// MIRROR ของ shared/protocol.mjs — extension import นอกโฟลเดอร์ตัวเองไม่ได้
// แก้ไฟล์ไหนต้องแก้อีกไฟล์ด้วย (ค่าต้องตรงกันทุกตัว)

export const PROTOCOL_VERSION = 1;
export const SERVICE = "bmkode-story";
export const DEFAULT_PORT = 26262;
export const PORT_SCAN_SPAN = 20;

export const MSG = Object.freeze({
  EXT_HELLO: "ext.hello",
  EXT_STATUS: "ext.status",
  EXT_PROGRESS: "ext.progress",
  EXT_RESULT: "ext.result",
  EXT_ERROR: "ext.error",
  EXT_PONG: "ext.pong",
  EXT_CAPTURE: "ext.capture",
  COMMAND: "ext.command",
  EXT_PING: "ext.ping",
});

export const ACTION = Object.freeze({
  PING: "ping",
  STATUS: "status",
  GEMINI_STATUS: "gemini.status",
  GEMINI_ENSURE_TAB: "gemini.ensureTab",
  GEMINI_GENERATE: "gemini.generate",
  GEMINI_ABORT: "gemini.abort",
  GEMINI_UPLOAD: "gemini.upload",
  FLOW_STATUS: "flow.status",
  FLOW_ENSURE_TAB: "flow.ensureTab",
  FLOW_HARVEST_COOKIES: "flow.harvestCookies",
  FLOW_MINT_CAPTCHA: "flow.mintCaptcha",
  FLOW_REFRESH_CAPTCHA: "flow.refreshCaptcha",
  FLOW_VIDEO_SUBMIT: "flow.video.submit",   // {mode, prompt, model, aspect, imageMediaId|imageMediaIds, crop, projectId} → mint VIDEO_GENERATION แล้วยิง batchexecute ในแท็บ Flow → { mediaId }
  FLOW_VIDEO_POLL: "flow.video.poll",       // {mediaIds} → { items: [{mediaId, status, error, videoUrl}] } (jwpduf)
  FLOW_MEDIA_URL: "flow.media.url",         // {mediaId} → { videoUrl, imageUrl, status } (as29s)
  FLOW_IMAGE_UPLOAD: "flow.image.upload",   // {projectId, base64, mime} → mint UPLOAD_IMAGE แล้ว maseQ ในแท็บ → { mediaId, size }
  FLOW_IMAGE_GENERATE: "flow.image.generate", // {projectId, prompt, model, aspect, referenceMediaIds, seed} → mint IMAGE_GENERATION แล้ว ogiZ0b → { mediaId, url, seed }
  FLOW_PROJECT_CREATE: "flow.project.create", // {title} → jHPbke ในแท็บ Flow → { projectId } (tRPC createProject ตอบ 404 ตั้งแต่ 17/9/2569)
  PROVIDER_OPEN_ALL: "provider.openAll",     // {activate} → เปิด/ปลุกแท็บ gemini.google.com/app, labs.google/fx, flow.google.com (ต่ออายุ session)
});

export const CAPABILITIES = Object.freeze([
  ACTION.PING, ACTION.STATUS, ACTION.GEMINI_STATUS, ACTION.GEMINI_ENSURE_TAB, ACTION.GEMINI_GENERATE,
  ACTION.GEMINI_ABORT, ACTION.GEMINI_UPLOAD, ACTION.FLOW_STATUS, ACTION.FLOW_ENSURE_TAB,
  ACTION.FLOW_HARVEST_COOKIES, ACTION.FLOW_MINT_CAPTCHA, ACTION.FLOW_REFRESH_CAPTCHA, ACTION.PROVIDER_OPEN_ALL,
  ACTION.FLOW_VIDEO_SUBMIT, ACTION.FLOW_VIDEO_POLL, ACTION.FLOW_MEDIA_URL, ACTION.FLOW_IMAGE_UPLOAD, ACTION.FLOW_IMAGE_GENERATE, ACTION.FLOW_PROJECT_CREATE,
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

// health ของ bridge ต้องระบุ service + protocol ตรง และ version ของเราต้องอยู่ในช่วงที่ bridge รับ
export function compatibleHealth(payload, ownVersion) {
  if (!payload || typeof payload !== "object") return false;
  if (String(payload.service || "") !== SERVICE) return false;
  if (Number(payload.protocolVersion) !== PROTOCOL_VERSION) return false;
  const expected = String(payload.extensionVersion || "");
  const minimum = String(payload.extensionVersionMinimum || "");
  const isVer = (v) => /^\d+(?:\.\d+)*$/.test(v);
  if (minimum && isVer(ownVersion) && isVer(minimum) && isVer(expected)) {
    return compareVersions(ownVersion, minimum) >= 0 && compareVersions(ownVersion, expected) <= 0;
  }
  return expected === ownVersion;
}
