// Google Flow direct API client — port จาก ref2 `Blue SP_ai/server/flow-client.mjs` (request-for-request)
// endpoint/header/body ยืนยันจาก ref1/ref2 (disassemble labs_generate.pyc + HAR) — ค่าที่ส่งต้องตรงเป๊ะ ห้ามเดา
//
// Auth: labs.google (session / createProject / media redirect) ใช้ Cookie ที่ extension harvest มา;
//       aisandbox-pa (upload / image / video / poll / concat) ใช้ Bearer access_token จาก session
// reCAPTCHA token ต้องมาจาก extension (grecaptcha ในแท็บ Flow จริง) — IMAGE_GENERATION / VIDEO_GENERATION
import { randomUUID } from "node:crypto";

export const SANDBOX_BASE = "https://aisandbox-pa.googleapis.com/v1";
const SESSION_URLS = ["https://labs.google/fx/api/auth/session", "https://flow.google.com/api/auth/session"];
const CREATE_PROJECT_URL = "https://labs.google/fx/api/trpc/project.createProject";
const MEDIA_REDIRECT_URL = "https://labs.google/fx/api/trpc/media.getMediaUrlRedirect?name=";
const TOOL = "PINHOLE";
// UA ของ Chrome จริง — ref2 ยืนยันว่า client ที่ใช้งานได้ส่งค่านี้ (UA "node" ไม่มีเหตุผลให้ server เชื่อ)
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36";
export const RECAPTCHA_ACTION_IMAGE = "IMAGE_GENERATION";
export const RECAPTCHA_ACTION_VIDEO = "VIDEO_GENERATION";
export const IMAGE_MODEL_DEFAULT = "NARWHAL";
const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 300_000;
const AUDIO_FAILURE_PREFERENCE = "BLOCK_SILENCED_VIDEOS";

export const IMAGE_ASPECT = { portrait: "IMAGE_ASPECT_RATIO_PORTRAIT", landscape: "IMAGE_ASPECT_RATIO_LANDSCAPE", square: "IMAGE_ASPECT_RATIO_SQUARE", threeFour: "IMAGE_ASPECT_RATIO_PORTRAIT_THREE_FOUR" };
export const VIDEO_ASPECT = { portrait: "VIDEO_ASPECT_RATIO_PORTRAIT", landscape: "VIDEO_ASPECT_RATIO_LANDSCAPE" };

function randomSeed() { return Math.floor(Math.random() * 1_000_000); }
function normalizedSeed(v) { const n = Number(v); return Number.isInteger(n) && n >= 0 ? n : randomSeed(); }
function required(value, label) { if (typeof value === "string" ? !value.trim() : !value) throw new Error(`${label} is required before submit`); }
function sessionId() { return `;${Date.now()}`; }
function clientContext(recaptchaToken, projectId) {
  return { projectId, tool: TOOL, sessionId: sessionId(), recaptchaContext: { token: recaptchaToken, applicationType: "RECAPTCHA_APPLICATION_TYPE_WEB" } };
}
function sandboxHeaders(accessToken) {
  return { authorization: `Bearer ${accessToken}`, "content-type": "text/plain;charset=UTF-8", accept: "*/*", "user-agent": UA };
}

// หา key แรกในโครง tRPC/JSON ซ้อน (ตาม _deep_find ของ client Python ที่ยืนยันแล้ว)
export function deepFind(value, key) {
  if (value && typeof value === "object") {
    if (!Array.isArray(value) && value[key] !== undefined && value[key] !== null && value[key] !== "") return value[key];
    for (const v of Object.values(value)) { const found = deepFind(v, key); if (found !== undefined && found !== null && found !== "") return found; }
  }
  return undefined;
}

const FAILURE_REASON_KEYS = ["raiMediaFilteredReasons", "raiMediaFilteredReason", "failureReason", "failureReasons", "errorMessage", "mediaGenerationStatusReason"];
const REASON_KEY_HINTS = ["reason", "filtered", "failure", "error", "rejected", "blocked"];
function reasonLikeItems(obj, out = []) {
  if (Array.isArray(obj)) for (const item of obj) reasonLikeItems(item, out);
  else if (obj && typeof obj === "object") for (const [key, val] of Object.entries(obj)) {
    const low = key.toLowerCase();
    if (REASON_KEY_HINTS.some((h) => low.includes(h)) && (typeof val === "string" || Array.isArray(val))) out.push([key, val]);
    reasonLikeItems(val, out);
  }
  return out;
}
export function failureReason(data) {
  const parts = []; const seen = new Set();
  const add = (key, val) => {
    if (seen.has(key) || val === null || val === undefined || val === "") return;
    const text = (Array.isArray(val) ? val.filter((v) => v !== null && v !== "").map(String).join(", ") : typeof val === "object" ? String(val.message || JSON.stringify(val)) : String(val)).trim();
    if (text) { seen.add(key); parts.push(`${key}=${text}`); }
  };
  for (const key of FAILURE_REASON_KEYS) add(key, deepFind(data, key));
  for (const [key, val] of reasonLikeItems(data)) add(key, val);
  return parts.join(" · ");
}

// ------------------------------------------------------------------ tracing (Log dock → Dev)
let tracer = null;
export function setTracer(fn) { tracer = fn; }
// request ที่ส่งซ้ำได้อย่างปลอดภัย (ไม่สร้างงานใหม่/ไม่เสียเครดิต) — retry เองเมื่อ network ล้ม ("fetch failed" จาก undici เกิดเป็นครั้งคราว)
const IDEMPOTENT = new Set(["session", "pollStatus", "resolveUrl", "concatPoll", "download", "credits"]);
async function tracedFetch(label, url, opts = {}) {
  const attempts = IDEMPOTENT.has(label) ? 4 : 1;
  for (let attempt = 1; ; attempt += 1) {
    const startedAt = Date.now();
    const signal = opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000);
    let res;
    try { res = await fetch(url, { ...opts, signal }); } catch (err) {
      const ms = Date.now() - startedAt;
      const userAbort = opts.signal?.aborted;
      const message = userAbort ? "ยกเลิก" : err.name === "TimeoutError" ? "timeout 90 วิ" : `${err.message}${err.cause?.code ? ` (${err.cause.code})` : ""}`;
      tracer?.({ label, url, ok: false, ms, error: message });
      if (!userAbort && attempt < attempts) { await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1))); continue; }
      const e = new Error(`[${label}] เรียก ${url} ไม่สำเร็จ: ${message}`); e.code = userAbort ? "ABORTED" : "NETWORK"; throw e;
    }
    tracer?.({ label, url, ok: res.ok, status: res.status, ms: Date.now() - startedAt });
    if (res.status >= 500 && attempt < attempts) { await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1))); continue; }
    return res;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" }));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" })); }, { once: true });
  });
}

// ------------------------------------------------------------------ session
export async function getAccessToken(cookieHeader, signal) {
  if (!cookieHeader) throw Object.assign(new Error("no cookie to authenticate with"), { code: "FLOW_SIGNED_OUT" });
  let lastError = null;
  for (const url of SESSION_URLS) {
    const res = await tracedFetch("session", url, { signal, headers: { cookie: cookieHeader, "user-agent": UA, accept: "application/json", referer: "https://flow.google.com/" } });
    if (res.status === 401 || res.status === 403) { lastError = Object.assign(new Error("cookie ถูกปฏิเสธ (ล็อกเอาต์หรือหมดอายุ)"), { code: "FLOW_SIGNED_OUT" }); continue; }
    if (res.status >= 400) { lastError = new Error(`session HTTP ${res.status}`); continue; }
    const data = await res.json().catch(() => null);
    const token = data?.access_token;
    if (token) return { accessToken: token, expires: data.expires || null, email: data?.user?.email || null, sessionUrl: url };
    const keys = data && typeof data === "object" ? Object.keys(data) : [];
    lastError = Object.assign(new Error(`ไม่มี access_token ใน session (ยังไม่ล็อกอิน?) — keys: [${keys.join(", ")}]`), { code: "FLOW_SIGNED_OUT" });
  }
  throw lastError || new Error("session failed");
}

// ------------------------------------------------------------------ project (room)
const CREATE_PROJECT_URLS = [
  CREATE_PROJECT_URL,
  "https://flow.google.com/fx/api/trpc/project.createProject",
  "https://flow.google.com/api/trpc/project.createProject",
];
export async function createProject(cookieHeader, title, signal) {
  let last = null;
  for (const url of CREATE_PROJECT_URLS) {
    const origin = new URL(url).origin;
    const res = await tracedFetch("createProject", url, {
      method: "POST", signal,
      headers: { "content-type": "application/json", accept: "*/*", origin, referer: origin === "https://labs.google" ? "https://labs.google/fx/tools/flow" : "https://flow.google.com/", "user-agent": UA, cookie: cookieHeader },
      body: JSON.stringify({ json: { projectTitle: title || "BMKODE STORY", toolName: TOOL } }),
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) { last = Object.assign(new Error(`create project HTTP ${res.status} (${origin})`), { code: "FLOW_SIGNED_OUT", http: res.status }); continue; }
    if (res.status >= 400) throw new Error(`create project HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { last = last || Object.assign(new Error(`create project: ${origin} ไม่ใช่ API (ตอบ HTML)`), { code: "FLOW_SIGNED_OUT" }); continue; } // host นี้ตอบหน้าเว็บ ไม่ใช่ tRPC → ลองตัวถัดไป
    const projectId = deepFind(data, "projectId");
    if (!projectId) throw new Error(`create project returned no projectId: ${text.slice(0, 160)}`);
    return String(projectId);
  }
  throw last || new Error("create project failed");
}

// ------------------------------------------------------------------ sandbox POST
async function sandboxPost(label, url, accessToken, body, signal) {
  const res = await tracedFetch(label, url, { method: "POST", signal, headers: sandboxHeaders(accessToken), body: JSON.stringify(body) });
  const text = await res.text();
  if (res.status === 401) throw Object.assign(new Error("Flow session หมดอายุ (HTTP 401)"), { code: "FLOW_SESSION_EXPIRED" });
  // 403 ปล่อยเป็นกลาง — retry ได้เฉพาะเมื่อข้อความบอกชัดว่า reCAPTCHA evaluation/assessment failed (ref1 §3.5)
  if (res.status === 403) throw Object.assign(new Error(`HTTP 403: ${text.slice(0, 300)}`), { code: "FLOW_403", http: 403 });
  if (res.status === 429) throw Object.assign(new Error(`HTTP 429: ${text.slice(0, 200)}`), { code: "FLOW_RATE_LIMIT", http: 429 });
  if (res.status >= 400) throw Object.assign(new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`), { http: res.status });
  try { return JSON.parse(text); } catch { throw new Error("sandbox response was not JSON"); }
}

export function isRecaptchaRejection(message = "") {
  const v = String(message || "");
  return /recaptcha\s+(?:evaluation|assessment)\s+failed/i.test(v) || (/\b403\b/.test(v) && /recaptcha/i.test(v));
}

// ------------------------------------------------------------------ upload (ไม่ต้องมี reCAPTCHA)
export async function uploadImageBytes(accessToken, projectId, bytes, signal) {
  required(accessToken, "accessToken"); required(projectId, "projectId");
  if (!bytes?.length) throw new Error("ไม่มีข้อมูลรูปให้อัปโหลด");
  const data = await sandboxPost("uploadImage", `${SANDBOX_BASE}/flow/uploadImage`, accessToken, { clientContext: { projectId, tool: TOOL }, imageBytes: Buffer.from(bytes).toString("base64") }, signal);
  const name = data?.media?.name || deepFind(data, "name");
  if (!name) throw new Error("uploadImage returned no media name");
  return String(name);
}

// ------------------------------------------------------------------ image
export async function generateImage({ accessToken, projectId, recaptchaToken, prompt, aspect = "portrait", model = IMAGE_MODEL_DEFAULT, referenceMediaIds = [], seed: requestedSeed, signal }) {
  required(accessToken, "accessToken"); required(projectId, "projectId"); required(recaptchaToken, "recaptchaToken"); required(prompt, "prompt"); required(model, "image model");
  const seed = normalizedSeed(requestedSeed);
  const imageInputs = referenceMediaIds.filter(Boolean).map((name) => ({ imageInputType: "IMAGE_INPUT_TYPE_REFERENCE", name }));
  const ctx = clientContext(recaptchaToken, projectId);
  const body = {
    clientContext: ctx, mediaGenerationContext: { batchId: randomUUID() }, useNewMedia: true,
    requests: [{ clientContext: ctx, imageModelName: model, imageAspectRatio: IMAGE_ASPECT[aspect] || IMAGE_ASPECT.portrait, structuredPrompt: { parts: [{ text: prompt }] }, seed, imageInputs }],
  };
  const data = await sandboxPost("generateImage", `${SANDBOX_BASE}/projects/${encodeURIComponent(projectId)}/flowMedia:batchGenerateImages`, accessToken, body, signal);
  const url = String(deepFind(data, "fifeUrl") || "").trim();
  const media = Array.isArray(data?.media) ? data.media[0] : data?.media;
  const mediaId = String(media?.name || media?.mediaId || deepFind(data, "mediaId") || deepFind(data, "name") || "").trim();
  const workflowId = String(deepFind(data, "workflowId") || deepFind(data, "workflowName") || "").trim();
  if (!url && !mediaId) {
    const reason = failureReason(data) || `response shape: ${data && typeof data === "object" ? Object.keys(data).sort().join(", ") : "empty"}`;
    throw Object.assign(new Error(`Flow ไม่คืน checkpoint ของภาพ — ${reason}`), { code: "FLOW_IMAGE_REJECTED" });
  }
  return { accepted: true, mediaId, pendingMediaName: mediaId, workflowId, seed, url };
}

// ------------------------------------------------------------------ video (Reference-to-Video)
export async function submitR2V({ accessToken, projectId, recaptchaToken, prompt, videoModel, aspect = "portrait", referenceMediaIds, seed: requestedSeed, signal }) {
  required(accessToken, "accessToken"); required(projectId, "projectId"); required(recaptchaToken, "recaptchaToken"); required(prompt, "prompt"); required(videoModel, "video model");
  if (!Array.isArray(referenceMediaIds) || !referenceMediaIds.filter(Boolean).length) throw new Error("reference image is required before video submit");
  const seed = normalizedSeed(requestedSeed);
  const batchId = randomUUID();
  const body = {
    mediaGenerationContext: { batchId, audioFailurePreference: AUDIO_FAILURE_PREFERENCE },
    clientContext: clientContext(recaptchaToken, projectId),
    requests: [{ aspectRatio: VIDEO_ASPECT[aspect] || VIDEO_ASPECT.portrait, textInput: { structuredPrompt: { parts: [{ text: prompt }] } }, videoModelKey: videoModel, seed, metadata: {}, referenceImages: referenceMediaIds.map((mediaId) => ({ mediaId, imageUsageType: "IMAGE_USAGE_TYPE_ASSET" })) }],
    useV2ModelConfig: true,
  };
  const data = await sandboxPost("submitR2V", `${SANDBOX_BASE}/video:batchAsyncGenerateVideoReferenceImages`, accessToken, body, signal);
  const mediaName = data?.media?.[0]?.name || deepFind(data, "name");
  if (!mediaName) throw Object.assign(new Error(`Flow ไม่คืนชื่อ media ของวิดีโอ — ${failureReason(data) || JSON.stringify(data).slice(0, 200)}`), { code: "FLOW_VIDEO_REJECTED" });
  const workflow = Array.isArray(data?.workflows) ? data.workflows[0] : data?.workflows;
  return { accepted: true, pendingMediaName: String(mediaName), workflowId: String(workflow?.workflowId || workflow?.name || deepFind(data, "workflowId") || ""), batchId, seed };
}

// I2V "Frames to Video": ภาพ storyboard เป็นเฟรมแรกจริงของคลิป (ต่อเนื่อง/ตรงภาพกว่า R2V ที่ใช้ภาพเป็น ingredient) — endpoint เดียวกับ ref2 startVideoFromImage
export async function submitI2V({ accessToken, projectId, recaptchaToken, prompt, videoModel, aspect = "portrait", startImageMediaId, seed: requestedSeed, signal }) {
  required(accessToken, "accessToken"); required(projectId, "projectId"); required(recaptchaToken, "recaptchaToken"); required(prompt, "prompt"); required(videoModel, "video model"); required(startImageMediaId, "start image");
  const seed = normalizedSeed(requestedSeed);
  const batchId = randomUUID();
  const body = {
    mediaGenerationContext: { batchId, audioFailurePreference: AUDIO_FAILURE_PREFERENCE },
    clientContext: clientContext(recaptchaToken, projectId),
    requests: [{ aspectRatio: VIDEO_ASPECT[aspect] || VIDEO_ASPECT.portrait, textInput: { structuredPrompt: { parts: [{ text: prompt }] } }, videoModelKey: videoModel, seed, metadata: {}, startImage: { mediaId: startImageMediaId } }],
    useV2ModelConfig: true,
  };
  const data = await sandboxPost("submitI2V", `${SANDBOX_BASE}/video:batchAsyncGenerateVideoStartImage`, accessToken, body, signal);
  const mediaName = data?.media?.[0]?.name || deepFind(data, "name");
  if (!mediaName) throw Object.assign(new Error(`Flow ไม่คืนชื่อ media ของวิดีโอ (I2V) — ${failureReason(data) || JSON.stringify(data).slice(0, 200)}`), { code: "FLOW_VIDEO_REJECTED" });
  const workflow = Array.isArray(data?.workflows) ? data.workflows[0] : data?.workflows;
  return { accepted: true, pendingMediaName: String(mediaName), workflowId: String(workflow?.workflowId || workflow?.name || deepFind(data, "workflowId") || ""), batchId, seed };
}

// probe: ส่ง I2V พร้อมฟิลด์เพิ่มใน requests[0] (หรือ model key อื่น) เพื่อหาวิธีระบุความยาวคลิปของ Veo — ฟิลด์ที่ API ไม่รู้จักจะได้ 400 "Unknown name" ทันที
export async function probeI2V({ accessToken, projectId, recaptchaToken, prompt, videoModel, aspect = "portrait", startImageMediaId, extra = {}, mode = "i2v", topExtra = {}, signal }) {
  const imagePart = mode === "r2v" ? { referenceImages: [{ mediaId: startImageMediaId, imageUsageType: "IMAGE_USAGE_TYPE_ASSET" }] } : { startImage: { mediaId: startImageMediaId } };
  const endpoint = mode === "r2v" ? "video:batchAsyncGenerateVideoReferenceImages" : "video:batchAsyncGenerateVideoStartImage";
  const body = {
    mediaGenerationContext: { batchId: randomUUID(), audioFailurePreference: AUDIO_FAILURE_PREFERENCE },
    clientContext: clientContext(recaptchaToken, projectId),
    requests: [{ aspectRatio: VIDEO_ASPECT[aspect] || VIDEO_ASPECT.portrait, textInput: { structuredPrompt: { parts: [{ text: prompt }] } }, videoModelKey: videoModel, seed: normalizedSeed(), metadata: {}, ...imagePart, ...extra }],
    useV2ModelConfig: true,
    ...topExtra,
  };
  try {
    const data = await sandboxPost("probe-" + mode, `${SANDBOX_BASE}/${endpoint}`, accessToken, body, signal);
    const mediaName = data?.media?.[0]?.name || deepFind(data, "name");
    return { ok: Boolean(mediaName), pendingMediaName: mediaName ? String(mediaName) : "", detail: mediaName ? "" : JSON.stringify(data).slice(0, 300) };
  } catch (error) {
    return { ok: false, detail: String(error?.message || error).slice(0, 300), http: error?.http };
  }
}

export async function pollStatus(accessToken, projectId, mediaName, signal) {
  const data = await sandboxPost("pollStatus", `${SANDBOX_BASE}/video:batchCheckAsyncVideoGenerationStatus`, accessToken, { media: [{ name: mediaName, projectId }] }, signal);
  if (deepFind(data, "fifeUrl")) return { done: true, data };
  const status = String(deepFind(data, "mediaGenerationStatus") || "").toUpperCase();
  if (status.includes("SUCCESS")) return { done: true, data };
  if (status.includes("FAIL") || status.includes("ERROR")) {
    const reason = failureReason(data) || `raw: ${JSON.stringify(data).slice(0, 400)}`;
    throw Object.assign(new Error(`Flow แจ้งว่างานล้มเหลว: ${status} — ${reason}`), { code: "MEDIA_GENERATION_STATUS_FAILED", definitive: true, reason });
  }
  return { done: false, status };
}

// URL ของ media ที่เสร็จแล้ว (ว่าง = ยังไม่พร้อม)
export async function resolveMediaUrl(cookieHeader, mediaName, signal) {
  required(cookieHeader, "cookieHeader"); required(mediaName, "mediaName");
  const endpoint = MEDIA_REDIRECT_URL + encodeURIComponent(mediaName);
  const res = await tracedFetch("resolveUrl", endpoint, { signal, redirect: "manual", headers: { cookie: cookieHeader, "user-agent": UA, accept: "*/*", referer: "https://labs.google/fx/tools/flow" } });
  const location = res.headers?.get?.("location") || "";
  if (location) { res.body?.cancel?.(); return new URL(location, endpoint).href; }
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error(`media session rejected (HTTP ${res.status})`), { code: "FLOW_SESSION_EXPIRED" });
  if (!res.ok) { res.body?.cancel?.(); return ""; }
  const contentType = String(res.headers?.get?.("content-type") || "").toLowerCase();
  if (res.url && res.url !== endpoint && !contentType.includes("application/json")) { res.body?.cancel?.(); return res.url; }
  res.body?.cancel?.();
  return "";
}

export async function waitForImage({ cookieHeader, checkpoint, signal, timeoutMs = POLL_TIMEOUT_MS, onTick }) {
  if (checkpoint.url) return { ...checkpoint, url: checkpoint.url };
  const mediaName = String(checkpoint.pendingMediaName || checkpoint.mediaId || "").trim();
  required(mediaName, "image checkpoint mediaName");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const url = await resolveMediaUrl(cookieHeader, mediaName, signal);
    if (url) return { ...checkpoint, mediaId: checkpoint.mediaId || mediaName, url };
    if (Date.now() >= deadline) throw Object.assign(new Error("รอผลภาพจาก Flow นานเกินกำหนด แต่ระบบรับงานแล้ว — จะไม่ส่งซ้ำ"), { code: "FLOW_ACCEPTED_UNRESOLVED" });
    onTick?.();
    await sleep(POLL_INTERVAL_MS, signal);
  }
}

export async function waitForVideo({ accessToken, cookieHeader, projectId, checkpoint, signal, timeoutMs = POLL_TIMEOUT_MS, onTick }) {
  const mediaName = String(checkpoint.pendingMediaName || "").trim();
  required(mediaName, "video checkpoint mediaName");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const st = await pollStatus(accessToken, projectId, mediaName, signal);
    if (st.done) {
      const url = String(deepFind(st.data, "fifeUrl") || "").trim() || await resolveMediaUrl(cookieHeader, mediaName, signal);
      if (url) return { ...checkpoint, mediaId: mediaName, url, videoGenerationMode: String(deepFind(st.data, "videoGenerationMode") || "") };
    }
    if (Date.now() >= deadline) throw Object.assign(new Error("รอผลวิดีโอจาก Flow นานเกินกำหนด แต่ระบบรับงานแล้ว — จะไม่ส่งซ้ำ"), { code: "FLOW_ACCEPTED_UNRESOLVED" });
    onTick?.(st.status);
    await sleep(POLL_INTERVAL_MS, signal);
  }
}

// ------------------------------------------------------------------ concat (Flow ต่อวิดีโอให้เอง — ไม่ต้อง ffmpeg, Bearer อย่างเดียว)
const NS_PER_SECOND = 1_000_000_000;
export async function concatenateVideos({ accessToken, cookieHeader, clips, signal, onTick }) {
  // clips: [{ mediaId, seconds }]
  const items = (clips || []).filter((c) => c?.mediaId);
  if (!items.length) throw new Error("ไม่มีคลิปฉากให้ต่อ");
  const body = { inputVideos: items.map((c) => { const s = Math.round(c.seconds) || 8; return { mediaGenerationId: c.mediaId, length: String(s * NS_PER_SECOND), startTimeOffset: "0s", endTimeOffset: `${s}s` }; }) };
  let start;
  for (let attempt = 0; ; attempt += 1) {
    try { start = await sandboxPost("concatStart", `${SANDBOX_BASE}:runVideoFxConcatenation`, accessToken, body, signal); break; }
    catch (err) { if (attempt < 2 && /HTTP 500/.test(err.message)) { await sleep(3000, signal); continue; } throw err; }
  }
  const opName = deepFind(start, "name");
  if (!opName) throw new Error("Flow ไม่คืนชื่อ operation ของงานต่อวิดีโอ");
  const pollBody = { operation: { operation: { name: opName } } };
  const deadline = Date.now() + 600_000;
  for (;;) {
    const st = await sandboxPost("concatPoll", `${SANDBOX_BASE}:runVideoFxCheckConcatenationStatus`, accessToken, pollBody, signal);
    const status = String(deepFind(st, "status") || "").toUpperCase();
    const encoded = deepFind(st, "encodedVideo");
    const mediaId = deepFind(st, "mediaGenerationId");
    const out = deepFind(st, "outputUri") || deepFind(st, "fifeUrl");
    if (typeof encoded === "string" && encoded.trim()) return { mediaId: opName, bytes: Buffer.from(encoded.trim(), "base64") };
    if (typeof mediaId === "string" && mediaId.trim()) { const url = await resolveMediaUrl(cookieHeader, mediaId.trim(), signal); if (url) return { mediaId: mediaId.trim(), url }; }
    if (typeof out === "string" && out.trim()) return { mediaId: opName, url: out.trim() };
    if (status.includes("FAIL") || status.includes("ERROR")) throw new Error(`Flow ต่อวิดีโอไม่สำเร็จ: ${status} — ${failureReason(st) || JSON.stringify(st).slice(0, 300)}`);
    if (Date.now() >= deadline) throw new Error("รอผลการต่อวิดีโอนานเกินกำหนด");
    onTick?.(status);
    await sleep(5_000, signal);
  }
}

// ------------------------------------------------------------------ credits (best effort — endpoint จาก ref1 get_credits)
export async function getCredits(accessToken, signal) {
  const res = await tracedFetch("credits", `${SANDBOX_BASE}/credits`, { signal, headers: sandboxHeaders(accessToken) });
  // 401/403 ที่นี่ = access token ใช้ไม่ได้ (session ของบัญชีนี้เก่า/ยังไม่เปิดใช้ Flow) — ต้องบอกผู้ใช้ ไม่ใช่เงียบ
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error(`Flow ปฏิเสธ access token (HTTP ${res.status})`), { code: "FLOW_TOKEN_REJECTED", http: res.status });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data) return null;
  const credits = Number(data.credits ?? deepFind(data, "credits"));
  return { credits: Number.isFinite(credits) ? credits : null, tier: String(data.userPaygateTier || deepFind(data, "userPaygateTier") || data.serviceTier || "") || null, raw: Object.keys(data) };
}

// ------------------------------------------------------------------ download (host allowlist + magic bytes + Range-friendly file)
const ALLOWED_HOST = /(?:^|\.)(?:google\.com|googleusercontent\.com|flow-content\.google|googleapis\.com)$/i;
export async function downloadMedia(url, kind, signal, maxBytes = kind === "image" ? 30 * 1024 * 1024 : 300 * 1024 * 1024) {
  let current = new URL(url);
  if (current.protocol !== "https:" || !ALLOWED_HOST.test(current.hostname)) throw new Error(`โฮสต์ media ไม่อยู่ใน allowlist: ${current.hostname}`);
  let res;
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    res = await tracedFetch("download", current.href, { signal, redirect: "manual", headers: { "user-agent": UA } });
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    current = new URL(res.headers.get("location") || "", current);
    if (current.protocol !== "https:" || !ALLOWED_HOST.test(current.hostname)) throw new Error(`redirect ไปโฮสต์ที่ไม่อนุญาต: ${current.hostname}`);
  }
  if (!res?.ok) throw new Error(`ดาวน์โหลด media ไม่สำเร็จ (HTTP ${res?.status || 0})`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("media ใหญ่เกินกำหนด");
  const ext = mediaExtension(kind, res.headers.get("content-type"), bytes);
  return { bytes, ext, contentType: res.headers.get("content-type") || "" };
}

export function mediaExtension(kind, contentType, bytes) {
  const type = String(contentType || "").split(";")[0].toLowerCase();
  if (kind === "image") {
    if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ".png";
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ".jpg";
    if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return ".webp";
    throw new Error(`ไฟล์ภาพจาก Flow ไม่ใช่ PNG/JPEG/WEBP (content-type ${type || "?"})`);
  }
  if (bytes.subarray(4, 8).toString("ascii") !== "ftyp") throw new Error(`ไฟล์วิดีโอจาก Flow ไม่ใช่ MP4 (content-type ${type || "?"})`);
  return ".mp4";
}

// อ่านความยาว mp4 จาก moov/mvhd (ไม่ใช้ ffprobe) — ยกจาก ref1 flow-engine
export function mp4DurationSeconds(buffer) {
  const findBox = (start, end, wanted) => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = buffer.readUInt32BE(offset);
      const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
      let header = 8;
      if (size === 1 && offset + 16 <= end) { size = Number(buffer.readBigUInt64BE(offset + 8)); header = 16; }
      if (size === 0) size = end - offset;
      if (!Number.isFinite(size) || size < header || offset + size > end) break;
      if (type === wanted) return { offset, size, header };
      offset += size;
    }
    return null;
  };
  const moov = findBox(0, buffer.length, "moov");
  if (!moov) return null;
  const mvhd = findBox(moov.offset + moov.header, moov.offset + moov.size, "mvhd");
  if (!mvhd) return null;
  const base = mvhd.offset + mvhd.header;
  const version = buffer[base];
  const timescale = buffer.readUInt32BE(version === 1 ? base + 20 : base + 12);
  const duration = version === 1 ? Number(buffer.readBigUInt64BE(base + 24)) : buffer.readUInt32BE(base + 16);
  return timescale ? duration / timescale : null;
}
