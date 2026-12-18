// BMKODE STORY — content script ในแท็บ flow.google.com (ISOLATED world)
//
// ยิง batchexecute ของหน้า Flow "จากในแท็บ" เอง (same-origin → cookie/at/f.sid/bl ครบ) — เส้นเดียวกับที่คนกดเจนในหน้าเว็บ
// ทำไม: ตั้งแต่ 14/9/2569 ~17:00 UTC aisandbox-pa REST (video:batchAsyncGenerate…) ตอบ 403 "reCAPTCHA evaluation failed"
// ทั้งที่ token/site key/action เหมือนกันเป๊ะกับตอนกดมือ ส่วน batchexecute จากหน้าเว็บผ่านปกติ (Floe.har 14/9/2569)
// รูปแบบ payload ถอดจาก HAR — ค่าคงที่ (22, 2, ตำแหน่ง null) ต้องส่งตามนั้น ห้ามเดา
// guard เป็น version-stamped: ฉีดซ้ำแล้วตัวใหม่ต้องชนะตัวเก่า (กติกาเดียวกับ gemini.js)
(() => {
  const GUARD = "__BMK_FLOW";
  const VERSION = 4; // 2 = เพิ่ม flow.image.upload / flow.image.generate (17/9/2569) · 3 = แก้ guard ให้รับ flow.image.* · 4 = flow.project.create (jHPbke)
  if (window[GUARD] >= VERSION) return;
  window[GUARD] = VERSION;

  const BATCH_URL = "/_/AiSandboxAngularFrontend/data/batchexecute";
  // 17/9/2569 (Flow new priority.har / Flow new01.har): ภาพก็ย้ายมา batchexecute — maseQ = อัปโหลดภาพ (base64 PNG + token UPLOAD_IMAGE),
  // ogiZ0b = เจนภาพ NARWHAL พร้อม reference (token IMAGE_GENERATION) ตอบ URL ทันทีไม่ต้อง poll
  const RPC = { I2V: "eb1hJf", R2V: "MZZa6b", POLL: "iFxMud", POLL_LEGACY: "jwpduf", MEDIA: "as29s", UPLOAD: "maseQ", IMAGE: "ogiZ0b", CREATE_PROJECT: "jHPbke" };
  // aspect วิดีโอ: 1 = แนวตั้ง 9:16 (ยืนยันจาก HAR: ภาพ 768×1376 → วิดีโอ 720×1280); 2 = แนวนอน (เดาจากลำดับ enum — ยังไม่ยืนยัน)
  const ASPECT = { portrait: 1, landscape: 2 };
  // aspect ภาพ (ogiZ0b) คนละ enum: 2 = แนวตั้ง 768×1376, 3 = แนวนอน 1376×768 (ยืนยันจาก HAR ทั้งคู่); 3:4 ยังไม่เห็นใน HAR → ใช้แนวตั้ง
  const IMAGE_ASPECT = { portrait: 2, landscape: 3, threeFour: 2 };
  // สถานะใน poll: [6] คิว · [2] กำลังเจน · [3] เสร็จ (มี URL ใน as29s) · [4,[null,msg],[msg]] = error (เช่น "Media not found." ช่วงแรกหลัง submit)
  const STATUS = { QUEUED: 6, GENERATING: 2, DONE: 3, ERROR: 4 };

  // ---------------------------------------------------------- page tokens (WIZ_global_data ใน inline script — อ่านได้จาก ISOLATED world)
  function pageTokens() {
    const html = [...document.scripts].map((s) => s.textContent || "").find((t) => t.includes("WIZ_global_data")) || document.documentElement.innerHTML;
    const pick = (key) => { const m = new RegExp(`"${key}":"((?:\\\\.|[^"\\\\])*)"`).exec(html); return m ? JSON.parse(`"${m[1]}"`) : ""; };
    return { at: pick("SNlM0e"), sid: pick("FdrFJe"), bl: pick("cfb2h"), hl: document.documentElement.lang || "th" };
  }
  function reqid() { return String(Math.floor(Math.random() * 900000) + 100000); }
  function uuid() { return crypto.randomUUID().toUpperCase(); }

  // ---------------------------------------------------------- batchexecute
  // response = ")]}'\n\n<len>\n[["wrb.fr","<rpcid>","<json>",null,null,null,"generic"],…]\n<len>\n[["e",…]]"
  function parseBatch(text, rpcid) {
    const out = { data: null, error: "", raw: "" };
    for (const line of text.split("\n")) {
      if (!line.startsWith("[[")) continue;
      let arr;
      try { arr = JSON.parse(line); } catch { continue; }
      for (const item of arr) {
        if (!Array.isArray(item)) continue;
        if (item[0] === "wrb.fr" && item[1] === rpcid) {
          if (typeof item[2] === "string") { try { out.data = JSON.parse(item[2]); } catch { out.error = "ตอบกลับไม่ใช่ JSON"; out.raw = item[2].slice(0, 300); } }
          else { out.error = `rpc ${rpcid} ไม่คืนข้อมูล`; out.raw = JSON.stringify(item).slice(0, 400); }
          return out;
        }
        if (item[0] === "er") { out.error = `rpc error ${item[5] ?? ""}`.trim(); out.raw = JSON.stringify(item).slice(0, 400); return out; }
      }
    }
    if (!out.error) { out.error = `ไม่พบผลของ rpc ${rpcid}`; out.raw = text.slice(0, 300); }
    return out;
  }

  async function rpc(rpcid, payload, { timeoutMs = 60_000 } = {}) {
    if (location.hostname !== "flow.google.com") throw Object.assign(new Error(`แท็บนี้อยู่ที่ ${location.hostname} — batchexecute ใช้ได้เฉพาะ flow.google.com`), { code: "FLOW_WRONG_HOST" });
    const t = pageTokens();
    if (!t.at) throw Object.assign(new Error("ไม่พบ at token ในหน้า Flow — ยังไม่ได้ล็อกอิน หรือหน้ายังโหลดไม่เสร็จ"), { code: "FLOW_SIGNED_OUT" });
    const params = new URLSearchParams({ rpcids: rpcid, "source-path": location.pathname, bl: t.bl, hl: t.hl, _reqid: reqid(), rt: "c" });
    if (t.sid) params.set("f.sid", t.sid);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(`${BATCH_URL}?${params}`, {
        method: "POST", credentials: "include", signal: controller.signal,
        headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8", "x-same-domain": "1" },
        body: `f.req=${encodeURIComponent(JSON.stringify([[[rpcid, JSON.stringify(payload), null, "generic"]]]))}&at=${encodeURIComponent(t.at)}&`,
      });
    } catch (error) {
      throw Object.assign(new Error(error?.name === "AbortError" ? `rpc ${rpcid} หมดเวลา ${Math.round(timeoutMs / 1000)} วิ` : `rpc ${rpcid}: ${error?.message || error}`), { code: "NETWORK" });
    } finally { clearTimeout(timer); }
    const text = await res.text();
    if (res.status === 401) throw Object.assign(new Error(`Flow ปฏิเสธ (HTTP 401) — ล็อกอินใหม่ในแท็บ`), { code: "FLOW_SIGNED_OUT" });
    if (!res.ok) throw Object.assign(new Error(`rpc ${rpcid} HTTP ${res.status}: ${text.replace(/\s+/g, " ").slice(0, 300)}`), { http: res.status, code: res.status === 403 ? "FLOW_RPC_FORBIDDEN" : "FLOW_RPC_HTTP" });
    const parsed = parseBatch(text, rpcid);
    if (parsed.error) throw Object.assign(new Error(`${parsed.error}${parsed.raw ? ` — ${parsed.raw}` : ""}`), { code: "FLOW_RPC_ERROR" });
    return parsed.data;
  }

  // ---------------------------------------------------------- video submit (I2V / R2V)
  // I2V (eb1hJf): [[[[null,null,[[[prompt]]]], model, aspect, null, [null, imageId, null,null,null, crop], [null×4, batchGuid, sessionGuid]]], [null,22,null,null,null, projectId, null×4, [token, 1]], [guid, 2]]
  // R2V (MZZa6b): [[[[null,null,[[[prompt]]]], [[null, imageId], …], model, aspect, null, [null×4, batchGuid, sessionGuid]]], …เหมือนกัน]
  // crop = [ymin, xmin, ymax, xmax] สัดส่วน 0..1 (0 ส่งเป็น null) — หน้าเว็บตัดขอบภาพให้พอดี aspect ก่อนส่ง (bridge คำนวณจากขนาดไฟล์จริง)
  function buildSubmitPayload({ mode, prompt, model, aspect, imageMediaId, imageMediaIds, crop, projectId, recaptchaToken }) {
    if (!prompt) throw new Error("prompt ว่าง");
    if (!model) throw new Error("ไม่มี model");
    if (!projectId) throw new Error("ไม่มี projectId");
    if (!recaptchaToken) throw new Error("ไม่มี reCAPTCHA token");
    const asp = ASPECT[aspect] || ASPECT.portrait;
    const promptPart = [null, null, [[[String(prompt)]]]];
    const guids = [null, null, null, null, uuid(), uuid()];
    let request;
    let rpcid;
    if (mode === "r2v") {
      const ids = (imageMediaIds && imageMediaIds.length ? imageMediaIds : [imageMediaId]).filter(Boolean);
      if (!ids.length) throw new Error("R2V ต้องมีภาพอ้างอิง");
      request = [promptPart, ids.map((id) => [null, id]), model, asp, null, guids];
      rpcid = RPC.R2V;
    } else {
      if (!imageMediaId) throw new Error("I2V ต้องมีภาพเฟรมแรก");
      const rect = Array.isArray(crop) && crop.length === 4 ? crop.map((v) => (Number(v) > 0 ? Number(v) : null)) : [null, null, 1, 1];
      request = [promptPart, model, asp, null, [null, imageMediaId, null, null, null, rect], guids];
      rpcid = RPC.I2V;
    }
    return { rpcid, payload: [[request], [null, 22, null, null, null, projectId, null, null, null, null, [recaptchaToken, 1]], [uuid(), 2]] };
  }
  async function submitVideo(args) {
    const { mode } = args;
    const { rpcid, payload } = buildSubmitPayload(args);
    const data = await rpc(rpcid, payload, { timeoutMs: 90_000 });
    // ตอบ: [null, 53, [[workflowId, null, null, [prompt, [ts], null, null, mediaId, batchGuid, [ts]], projectId]], [[mediaItem…]]]
    // mediaId (ตัวที่ใช้ poll/URL) อยู่ที่ [2][0][3][4] และซ้ำที่ [3][0][0] — [2][0][0] เป็น workflow id ไม่ใช่ media
    const first = Array.isArray(data?.[2]) ? data[2][0] : null;
    const mediaId = typeof first?.[3]?.[4] === "string" ? first[3][4] : (typeof data?.[3]?.[0]?.[0] === "string" ? data[3][0][0] : "");
    const workflowId = typeof first?.[0] === "string" ? first[0] : "";
    if (!mediaId) throw Object.assign(new Error(`Flow ไม่คืน media id ของวิดีโอ — ${JSON.stringify(data).slice(0, 300)}`), { code: "FLOW_VIDEO_REJECTED" });
    return { mediaId, workflowId, rpcid, mode: mode === "r2v" ? "r2v" : "i2v", raw: JSON.stringify(data).slice(0, 600) };
  }

  // ---------------------------------------------------------- poll / media url
  // item = [mediaId, projectId, ownerId, "CAE", null, [ [ts], prompt, …, [status], … ], null, [[…, videoUrl, …], [null,null,[sec]], [mediaId]]]
  function readItem(item) {
    const out = { mediaId: String(item?.[0] || ""), status: null, error: "", videoUrl: "", imageUrl: "", seconds: null };
    const meta = item?.[5];
    const st = Array.isArray(meta) ? meta[8] : null;
    if (Array.isArray(st)) {
      out.status = Number(st[0]);
      if (out.status === STATUS.ERROR) out.error = String(st?.[1]?.[1] || st?.[2]?.[0] || "error");
    }
    const walk = (v, depth = 0) => {
      if (depth > 8) return;
      if (typeof v === "string") {
        if (!out.videoUrl && v.startsWith("https://flow-content.google/video/")) out.videoUrl = v;
        else if (!out.imageUrl && v.startsWith("https://flow-content.google/image/")) out.imageUrl = v;
      } else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    };
    walk(item);
    const sec = item?.[7]?.[1]?.[2]?.[0];
    if (Number.isFinite(sec)) out.seconds = sec;
    return out;
  }

  async function pollVideo({ mediaIds }) {
    const ids = (mediaIds || []).filter(Boolean);
    if (!ids.length) throw new Error("ไม่มี media id ให้ poll");
    try {
      const data = await rpc(RPC.POLL, [ids, null, null, [1]], { timeoutMs: 30_000 });
      const items = Array.isArray(data?.[0]) ? data[0] : [];
      if (items.length) return { items: items.map(readItem) };
    } catch {
      // Fallback to legacy jwpduf
    }
    const data = await rpc(RPC.POLL_LEGACY, [null, null, ids.map((id) => [id])], { timeoutMs: 30_000 });
    const items = Array.isArray(data?.[2]) ? data[2] : [];
    return { items: items.map(readItem) };
  }

  async function mediaUrl({ mediaId }) {
    if (!mediaId) throw new Error("ไม่มี media id");
    const data = await rpc(RPC.MEDIA, [mediaId], { timeoutMs: 30_000 });
    return readItem(data);
  }

  // ---------------------------------------------------------- image upload (maseQ) / image generate (ogiZ0b)
  // HAR 17/9: maseQ = [[null,22,null,null,null, projectId, null×4, [token,1]], "<base64 PNG ไม่มี data: prefix>"]
  //   ตอบ [[mediaId, projectId, ownerId, "CAE", null, [...], [null, [...], [w,h]]], [mediaId, null, null, ["image.png", [ts], null, null, mediaId], projectId]]
  function buildUploadPayload({ projectId, recaptchaToken, base64 }) {
    if (!projectId) throw new Error("ไม่มี projectId");
    if (!recaptchaToken) throw new Error("ไม่มี reCAPTCHA token");
    if (!base64) throw new Error("ไม่มีข้อมูลรูป");
    return [[null, 22, null, null, null, projectId, null, null, null, null, [recaptchaToken, 1]], String(base64).replace(/^data:[^,]*,/, "")];
  }
  // แปลงรูปเป็น PNG เหมือนหน้าเว็บ (HAR ส่ง iVBORw0KGgo… เสมอ แม้ลากไฟล์ jpg เข้าไป) — ถ้าแปลงไม่ได้ส่ง bytes เดิม
  async function toPngBase64(base64, mime) {
    try {
      const bin = atob(String(base64).replace(/^data:[^,]*,/, ""));
      const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (bytes[0] === 0x89 && bytes[1] === 0x50) return base64; // PNG อยู่แล้ว
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime || "image/jpeg" }));
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      canvas.getContext("2d").drawImage(bmp, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(s);
    } catch { return base64; }
  }
  async function uploadImage(args) {
    const base64 = await toPngBase64(args.base64, args.mime);
    const data = await rpc(RPC.UPLOAD, buildUploadPayload({ ...args, base64 }), { timeoutMs: 120_000 });
    const mediaId = typeof data?.[0]?.[0] === "string" ? data[0][0] : (typeof data?.[1]?.[0] === "string" ? data[1][0] : "");
    if (!mediaId) throw Object.assign(new Error(`Flow ไม่คืน media id ของภาพที่อัปโหลด — ${JSON.stringify(data).slice(0, 300)}`), { code: "FLOW_UPLOAD_REJECTED" });
    const size = Array.isArray(data?.[0]?.[6]?.[2]) ? { width: data[0][6][2][0], height: data[0][6][2][1] } : null;
    return { mediaId, size, raw: JSON.stringify(data).slice(0, 300) };
  }

  // ogiZ0b: [null, [[null, null, [[refId,null,null,null,1], …], seed, aspect, model, null, clientCtx, [[[prompt]]], null, null, null, guid, guid]], count(1), clientCtx, [guid]]
  //   clientCtx = [null,22,null,null,null, projectId, null×4, [token,1]] — ส่งซ้ำทั้งใน request และชั้นนอก (ตาม HAR)
  //   ตอบ [[[mediaId, null, workflowId, null,null,null, [[… imageUrl …]], null, [w,h]]], [[workflowId, …]]] — URL มาทันที ไม่ต้อง poll
  function buildImagePayload({ prompt, model, aspect, referenceMediaIds, seed, projectId, recaptchaToken }) {
    if (!prompt) throw new Error("prompt ว่าง");
    if (!projectId) throw new Error("ไม่มี projectId");
    if (!recaptchaToken) throw new Error("ไม่มี reCAPTCHA token");
    const ctx = [null, 22, null, null, null, projectId, null, null, null, null, [recaptchaToken, 1]];
    const refs = (referenceMediaIds || []).filter(Boolean).map((id) => [id, null, null, null, 1]);
    const s = Number.isFinite(Number(seed)) && Number(seed) > 0 ? Math.floor(Number(seed)) : Math.floor(Math.random() * 2_000_000_000) + 1;
    const request = [null, null, refs.length ? refs : null, s, IMAGE_ASPECT[aspect] || IMAGE_ASPECT.portrait, model || "BELUGA", null, ctx, [[[String(prompt)]]], null, null, null, uuid(), uuid()];
    return { rpcid: RPC.IMAGE, payload: [null, [request], 1, ctx, [uuid()]], seed: s };
  }
  async function generateImage(args) {
    const { rpcid, payload, seed } = buildImagePayload(args);
    const data = await rpc(rpcid, payload, { timeoutMs: 180_000 });
    const first = Array.isArray(data?.[0]) ? data[0][0] : null;
    const mediaId = typeof first?.[0] === "string" ? first[0] : "";
    if (!mediaId) throw Object.assign(new Error(`Flow ไม่คืน media id ของภาพ — ${JSON.stringify(data).slice(0, 300)}`), { code: "FLOW_IMAGE_REJECTED" });
    const item = readItem(first);
    return { mediaId, url: item.imageUrl, workflowId: typeof first?.[2] === "string" ? first[2] : "", seed, raw: JSON.stringify(data).slice(0, 300) };
  }

  // ---------------------------------------------------------- create project (jHPbke) — HAR 17/9: ["projects/*", [null, [title]], [null, 22]] → [projectId, [title]] (ไม่ต้องมี reCAPTCHA)
  // ทำไม: tRPC labs.google/fx/api/trpc/project.createProject ตอบ 404 ตั้งแต่ 17/9/2569 → สร้างห้องผ่าน batchexecute เหมือนหน้าเว็บ
  function buildCreateProjectPayload({ title }) {
    return ["projects/*", [null, [String(title || "BMKODE STORY").slice(0, 120)]], [null, 22]];
  }
  async function createProject(args) {
    const data = await rpc(RPC.CREATE_PROJECT, buildCreateProjectPayload(args), { timeoutMs: 60_000 });
    const projectId = typeof data?.[0] === "string" ? data[0] : "";
    if (!projectId) throw Object.assign(new Error(`Flow ไม่คืน project id — ${JSON.stringify(data).slice(0, 300)}`), { code: "FLOW_PROJECT_REJECTED" });
    return { projectId, title: data?.[1]?.[0] || args.title || "" };
  }

  function status() {
    const t = pageTokens();
    return { signedIn: !!t.at, hasBl: !!t.bl, bl: t.bl, url: location.pathname, version: VERSION };
  }

  // ---------------------------------------------------------- wiring
  if (globalThis.__BMK_TEST__) { globalThis.__BMK_TEST__.flow = { parseBatch, buildSubmitPayload, readItem, buildUploadPayload, buildImagePayload, buildCreateProjectPayload }; return; }
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === "__bmk_flow_ping") { sendResponse({ ok: true, version: VERSION }); return false; }
    const run = async () => {
      if (msg?.type === "flow.rpc.status") return status();
      if (msg?.type === "flow.video.submit") return submitVideo(msg);
      if (msg?.type === "flow.video.poll") return pollVideo(msg);
      if (msg?.type === "flow.media.url") return mediaUrl(msg);
      if (msg?.type === "flow.image.upload") return uploadImage(msg);
      if (msg?.type === "flow.image.generate") return generateImage(msg);
      if (msg?.type === "flow.project.create") return createProject(msg);
      return undefined; // ไม่ใช่ของเรา (flow-wake.js ฟังอยู่ด้วย)
    };
    if (!/^flow\.(rpc|video|media|image|project)\./.test(String(msg?.type || ""))) return false;
    run().then((result) => sendResponse({ result })).catch((error) => sendResponse({ error: error?.message || String(error), code: error?.code || "", http: error?.http || 0 }));
    return true;
  });
})();
