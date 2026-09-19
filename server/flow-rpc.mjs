// Flow video ผ่าน batchexecute "ในแท็บ Flow" (extension/src/content/flow.js) — เส้นเดียวกับที่คนกดเจนในหน้าเว็บ
//
// ทำไมต้องมีเส้นนี้: 14/9/2569 ~17:00 UTC เป็นต้นมา aisandbox-pa REST (flow-client.mjs submitI2V/submitR2V) ตอบ
// 403 "reCAPTCHA evaluation failed" ทุกครั้งเฉพาะวิดีโอ ทั้งที่ token/site key/action เท่ากับตอนกดมือ (Floe.har) — ภาพยังผ่าน
// หน้าเว็บ Flow รุ่นใหม่ (boq_labs-ai-sandbox-frontend_20260912) ไม่เรียก aisandbox-pa ตรงแล้ว แต่ยิง batchexecute same-origin
// ที่นี่แค่แปลงค่า ↔ extension; bridge ไม่แตะ cookie/at ของหน้า Flow
import fs from "node:fs";
import { ACTION } from "../shared/protocol.mjs";

const POLL_INTERVAL_MS = 4_000;   // หน้าเว็บ poll ทุก 5 วิ
const POLL_TIMEOUT_MS = 300_000;
const NOT_FOUND_GRACE_MS = 90_000; // "Media not found." โผล่ช่วงแรกหลัง submit (เห็นใน HAR) — ยังไม่ถือว่าล้ม
export const STATUS = { QUEUED: 6, GENERATING: 2, DONE: 3, ERROR: 4 };
const STATUS_LABEL = { 6: "queued", 2: "generating", 3: "done", 4: "error" };

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" }));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" })); }, { once: true });
  });
}

// ---------------------------------------------------------------- ขนาดภาพ → กรอบตัด (crop) ให้พอดี aspect ของวิดีโอ
// หน้าเว็บส่ง [ymin, xmin, ymax, xmax] (0..1) ของภาพเฟรมแรก — HAR: 768×1376 → 9:16 = [0.003876, 0, 0.996124, 1] (ตัดบน-ล่างข้างละ 5.3px)
export function imageSize(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (b.length > 24 && b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      const sof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (sof) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}
export function cropRect(size, aspect = "portrait") {
  if (!size?.width || !size?.height) return null;
  const target = aspect === "landscape" ? 16 / 9 : 9 / 16;
  const ratio = size.width / size.height;
  if (Math.abs(ratio - target) < 1e-4) return [0, 0, 1, 1];
  if (ratio > target) { const keep = (size.height * target) / size.width; const x = (1 - keep) / 2; return [0, x, 1, 1 - x]; }
  const keep = (size.width / target) / size.height; const y = (1 - keep) / 2; return [y, 0, 1 - y, 1];
}
export function cropForFile(file, aspect) {
  try { return cropRect(imageSize(fs.readFileSync(file)), aspect); } catch { return null; }
}

// ---------------------------------------------------------------- submit
export async function submitVideo(registry, { mode = "i2v", prompt, model, aspect = "portrait", imageMediaId, imageMediaIds, crop, projectId, signal }) {
  if (!prompt) throw new Error("prompt is required before submit");
  if (!model) throw new Error("video model is required before submit");
  if (!projectId) throw new Error("projectId is required before submit");
  const r = await registry.command(ACTION.FLOW_VIDEO_SUBMIT, { mode, prompt, model, aspect, imageMediaId: imageMediaId || "", imageMediaIds: imageMediaIds || [], crop: crop || null, projectId }, { timeoutMs: 240_000, signal });
  if (!r?.mediaId) throw Object.assign(new Error(`Flow (rpc) ไม่คืน media id ของวิดีโอ — ${JSON.stringify(r).slice(0, 200)}`), { code: "FLOW_VIDEO_REJECTED" });
  return { accepted: true, pendingMediaName: String(r.mediaId), workflowId: String(r.workflowId || ""), transport: "rpc", mode: r.mode || mode, mintUrl: r.mintUrl || "" };
}

// ---------------------------------------------------------------- create project (jHPbke) — tRPC createProject ตอบ 404 ตั้งแต่ 17/9/2569
export async function createProject(registry, { title, signal }) {
  const r = await registry.command(ACTION.FLOW_PROJECT_CREATE, { title: String(title || "BMKODE STORY") }, { timeoutMs: 120_000, signal });
  if (!r?.projectId) throw Object.assign(new Error(`Flow (rpc) ไม่คืน project id — ${JSON.stringify(r).slice(0, 200)}`), { code: "FLOW_PROJECT_REJECTED" });
  return String(r.projectId);
}

// ---------------------------------------------------------------- image upload / generate (17/9/2569: ภาพย้ายมา batchexecute ด้วย — maseQ / ogiZ0b)
export function mediaMime(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "application/octet-stream";
}
export async function uploadImage(registry, { projectId, bytes, signal }) {
  if (!projectId) throw new Error("projectId is required before upload");
  if (!bytes?.length) throw new Error("ไม่มีข้อมูลรูปให้อัปโหลด");
  const r = await registry.command(ACTION.FLOW_IMAGE_UPLOAD, { projectId, base64: Buffer.from(bytes).toString("base64"), mime: mediaMime(bytes) }, { timeoutMs: 240_000, signal });
  if (!r?.mediaId) throw Object.assign(new Error(`Flow (rpc) ไม่คืน media id ของภาพที่อัปโหลด — ${JSON.stringify(r).slice(0, 200)}`), { code: "FLOW_UPLOAD_REJECTED" });
  return String(r.mediaId);
}
// คืนรูปเดียวกับ flow-client.generateImage: { accepted, mediaId, pendingMediaName, workflowId, seed, url } — ogiZ0b ให้ URL ทันที
export async function generateImage(registry, { projectId, prompt, aspect = "portrait", model = "NARWHAL", referenceMediaIds = [], seed, signal }) {
  if (!projectId) throw new Error("projectId is required before image submit");
  if (!prompt) throw new Error("prompt is required before image submit");
  const r = await registry.command(ACTION.FLOW_IMAGE_GENERATE, { projectId, prompt, model, aspect, referenceMediaIds: (referenceMediaIds || []).filter(Boolean), seed: Number(seed) || 0 }, { timeoutMs: 300_000, signal });
  if (!r?.mediaId) throw Object.assign(new Error(`Flow (rpc) ไม่คืน media id ของภาพ — ${JSON.stringify(r).slice(0, 200)}`), { code: "FLOW_IMAGE_REJECTED" });
  return { accepted: true, mediaId: String(r.mediaId), pendingMediaName: String(r.mediaId), workflowId: String(r.workflowId || ""), seed: r.seed, url: String(r.url || ""), transport: "rpc" };
}
// ภาพ: ปกติมี url แล้วตั้งแต่ตอน submit; ถ้าไม่มี (เช่น resume จาก checkpoint) ขอผ่าน as29s / poll
export async function waitForImage(registry, { projectId, checkpoint, signal, timeoutMs = POLL_TIMEOUT_MS, onTick }) {
  const mediaId = String(checkpoint.mediaId || checkpoint.pendingMediaName || "").trim();
  if (checkpoint.url) return { ...checkpoint, mediaId };
  if (!mediaId) throw new Error("image checkpoint mediaId is required");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const m = await mediaUrl(registry, { projectId, mediaId, signal });
    if (m?.imageUrl) return { ...checkpoint, mediaId, url: m.imageUrl };
    if (m?.status === STATUS.ERROR) throw Object.assign(new Error(`Flow แจ้งว่าภาพล้มเหลว: ${m.error || "error"}`), { code: "MEDIA_GENERATION_STATUS_FAILED", definitive: true, reason: m.error || "error" });
    if (Date.now() >= deadline) throw Object.assign(new Error("รอผลภาพจาก Flow นานเกินกำหนด"), { code: "FLOW_ACCEPTED_UNRESOLVED" });
    onTick?.("poll");
    await sleep(POLL_INTERVAL_MS, signal);
  }
}

// ---------------------------------------------------------------- poll → URL
export async function pollVideo(registry, { projectId, mediaId, signal }) {
  const r = await registry.command(ACTION.FLOW_VIDEO_POLL, { projectId, mediaIds: [mediaId] }, { timeoutMs: 60_000, signal });
  const item = (r?.items || []).find((x) => x.mediaId === mediaId) || r?.items?.[0] || null;
  return item;
}
export async function mediaUrl(registry, { projectId, mediaId, signal }) {
  return registry.command(ACTION.FLOW_MEDIA_URL, { projectId, mediaId }, { timeoutMs: 60_000, signal });
}

export async function waitForVideo(registry, { projectId, checkpoint, signal, timeoutMs = POLL_TIMEOUT_MS, onTick }) {
  const mediaId = String(checkpoint.pendingMediaName || "").trim();
  if (!mediaId) throw new Error("video checkpoint mediaName is required");
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  for (;;) {
    const item = await pollVideo(registry, { projectId, mediaId, signal });
    const status = item?.status ?? null;
    const label = STATUS_LABEL[status] || (status === null ? "pending" : `status ${status}`);
    if (status === STATUS.DONE || item?.videoUrl) {
      let url = item?.videoUrl || "";
      if (!url) { const m = await mediaUrl(registry, { projectId, mediaId, signal }); url = m?.videoUrl || ""; }
      if (url) return { ...checkpoint, mediaId, url, videoGenerationMode: "" , seconds: item?.seconds ?? null };
    }
    if (status === STATUS.ERROR) {
      const notFound = /not found/i.test(item?.error || "");
      if (!(notFound && Date.now() - startedAt < NOT_FOUND_GRACE_MS)) {
        throw Object.assign(new Error(`Flow แจ้งว่างานล้มเหลว: ${item?.error || "error"}`), { code: "MEDIA_GENERATION_STATUS_FAILED", definitive: !notFound, reason: item?.error || "error" });
      }
    }
    if (Date.now() >= deadline) throw Object.assign(new Error("รอผลวิดีโอจาก Flow นานเกินกำหนด แต่ระบบรับงานแล้ว — จะไม่ส่งซ้ำ"), { code: "FLOW_ACCEPTED_UNRESOLVED" });
    onTick?.(label);
    await sleep(POLL_INTERVAL_MS, signal);
  }
}
