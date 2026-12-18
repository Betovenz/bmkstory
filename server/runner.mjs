// Runner — ขับโปรเจกต์ผ่าน Google Flow: ห้อง → (character sheet → upload) → ต่อช็อต: ภาพ storyboard → วิดีโอ R2V → ดาวน์โหลด → ประกอบ
//
// กติกาที่ยึด (ref1 วัดจริง / ref2):
// - ต่อโปรเจกต์ทำทีละช็อตตามลำดับ (วิดีโอ n ต้องมี mediaId ภาพ n) ; ข้ามโปรเจกต์ขนานได้ตาม lane
// - เก็บ checkpoint ก่อน poll เสมอ; accepted แล้วห้าม resubmit (ยกเว้น 403 reCAPTCHA ที่ยังไม่เริ่มเจน และ FAILED แบบ definitive → seed ใหม่)
// - retry ในห้องเดิม MAX_RETRIES_IN_ROOM แล้วเปิดห้องใหม่ (re-upload reference) สูงสุด MAX_ROOMS
// - Stop = abort ทันทีทุก fetch/sleep (AbortController ต่อโปรเจกต์)
import fs from "node:fs";
import path from "node:path";
import { ACTION } from "../shared/protocol.mjs";
import { resolveShotModel, DEFAULT_IMAGE_STYLE, buildShotPrompts, buildCharacterSheetPrompt, buildLocationPlatePrompt, buildPropPlatePrompt, shotCharacters, shotProps, projectProps, locationKey, locationsNeedingPlates, projectLocations, IMAGE_MODEL } from "../shared/catalog.mjs";
import { newId } from "./store.mjs";
import * as flow from "./flow-client.mjs";
import * as flowRpc from "./flow-rpc.mjs";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildSrt } from "./assemble.mjs";
const ASSEMBLE_WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), "assemble-worker.mjs");

const MAX_RETRIES_IN_ROOM = 3;
// งานที่ Flow รับแล้วแต่สถานะค้าง "active" ไม่ขยับเกินเวลานี้ = งานหาย → ทิ้ง checkpoint เจนช็อตนั้นใหม่ (seed ใหม่) แล้วทำช็อตถัดไปต่อ
const STUCK_LIMIT_MS = { image: 6 * 60_000, video: 12 * 60_000 };
const MAX_STUCK_RESUBMITS = 3;
const MAX_ROOMS = 3;
const RETRY_DELAY_MS = 2_500;
const CHARACTER_ROOM_TITLE = "BMKODE characters";

export class Runner {
  constructor({ registry, store, log, trace, onProgress, mediaDir, mediaBaseUrl }) {
    this.registry = registry; this.store = store; this.log = log; this.trace = trace; this.onProgress = onProgress;
    this.mediaDir = mediaDir; this.mediaBaseUrl = mediaBaseUrl;
    this.session = null; // { cookieHeader, accessToken, fetchedAt, email }
    this.active = new Map(); // projectId -> AbortController
    this.lanes = 0;
    this.queue = [];
    this.draining = false;
    this.characterRoomId = null;
  }

  // ---------------------------------------------------------------- session (cookie จาก extension → access token)
  // ไม่ผูกกับบัญชีใด: harvest cookie จากเบราว์เซอร์ทุกครั้ง (เร็ว) แล้วขอ token ใหม่เมื่อ cookie เปลี่ยน (= สลับบัญชี/ล็อกอินใหม่) หรือหมดอายุ 25 นาที
  async ensureSession(signal, force = false) {
    const harvested = await this.registry.command(ACTION.FLOW_HARVEST_COOKIES, {}, { timeoutMs: 30_000, signal });
    const key = harvested.cookieHeader;
    if (!force && this.session && this.session.key === key && Date.now() - this.session.fetchedAt < 25 * 60_000) return this.session;
    const s = await flow.getAccessToken(harvested.cookieHeader, signal);
    const previousEmail = this.session?.email || null;
    this.session = { key, cookieHeader: harvested.cookieHeader, accessToken: s.accessToken, fetchedAt: Date.now(), email: s.email, sessionNames: harvested.sessionNames };
    if (previousEmail && previousEmail !== s.email) { this.characterRoomId = null; this.log(`สลับบัญชี Flow: ${mask(previousEmail)} → ${mask(s.email)}`, "info"); }
    else this.log(`Flow session พร้อม${s.email ? ` (${mask(s.email)})` : ""} · cookie ${harvested.sessionNames.join(", ")}`, "info");
    return this.session;
  }

  async probe(signal) {
    const s = await this.ensureSession(signal, true);
    try {
      const credits = await flow.getCredits(s.accessToken, signal);
      return { authenticated: true, email: s.email, credits: credits?.credits ?? null, tier: credits?.tier ?? null };
    } catch (error) {
      if (error?.code === "FLOW_TOKEN_REJECTED") return { authenticated: false, tokenRejected: true, email: s.email, error: `${error.message} — บัญชี ${s.email || "?"} ต้องเปิด flow.google.com แล้วล็อกอินใหม่ในโปรไฟล์ Chrome ที่มี Extension` };
      return { authenticated: true, email: s.email, credits: null, tier: null };
    }
  }

  // เปิดห้อง Flow: ถ้า 401 → รีเฟรชหน้า Flow (ให้ next-auth ต่ออายุ token) → harvest cookie ใหม่ → ลองอีกครั้ง; ยังไม่ผ่านบอกชัดว่าต้องล็อกอินใหม่
  async createRoom(title, signal) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const s = await this.ensureSession(signal, attempt > 0);
      try { return this.videoTransport() === "rpc" ? await flowRpc.createProject(this.registry, { title, signal }) : await flow.createProject(s.cookieHeader, title, signal); }
      catch (error) {
        if (error?.code !== "FLOW_SIGNED_OUT" || attempt > 0) {
          if (error?.code === "FLOW_SIGNED_OUT") throw Object.assign(new Error(`Flow ปฏิเสธบัญชี ${s.email || "?"} (${error.message}) — เปิด https://flow.google.com ในโปรไฟล์ Chrome ที่ติดตั้ง Extension, ล็อกอินบัญชีที่ใช้ Flow ได้ แล้วกด "รีเฟรชสถานะ"`), { code: "FLOW_SIGNED_OUT" });
          throw error;
        }
        this.log(`Flow ตอบ 401 ตอนเปิดห้อง (บัญชี ${s.email || "?"}) → เปิด labs.google/fx + flow.google.com ใหม่แล้ว harvest cookie อีกครั้ง`, "warn");
        await this.registry.command(ACTION.PROVIDER_OPEN_ALL, { activate: true, reload: true }, { timeoutMs: 120_000, signal }).catch((e) => this.log(`เปิดแท็บ Flow ไม่ได้: ${e.message}`, "warn"));
      }
    }
    throw new Error("เปิดห้อง Flow ไม่ได้");
  }

  // ---------------------------------------------------------------- helpers
  // mint reCAPTCHA ทีละอัน — งานขนานหลายตัว mint พร้อมกันบนแท็บ Flow เดียว (บวก parkOnProject/refresh คั่นกลาง) ทำให้ token ถูกปฏิเสธเป็นชุด
  async mint(action, projectId, signal) {
    const run = async () => {
      if (signal?.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
      const wait = (this.captchaCooldownUntil || 0) - Date.now();
      if (wait > 0) await sleep(wait, signal); // ช่วงพัก reCAPTCHA (ตั้งเมื่อถูกปฏิเสธ) — ทุกงานรอร่วมกัน
      const r = await this.registry.command(ACTION.FLOW_MINT_CAPTCHA, { captchaAction: action, projectId }, { timeoutMs: 150_000, signal });
      if (!r?.token) throw Object.assign(new Error(`Extension ไม่ได้ mint ${action} reCAPTCHA`), { code: "FLOW_CAPTCHA_FAILED" });
      this.lastMint = { url: r.url || "", onProject: r.onProject, siteKey: r.siteKey || "", knownKey: r.knownKey || "", at: Date.now() };
      if (r.siteKey && r.knownKey && r.siteKey !== r.knownKey && !this.warnedKey) { this.warnedKey = true; this.log(`site key ของ reCAPTCHA ในหน้า Flow (${r.siteKey}) ต่างจากค่าที่โค้ดรู้จัก (${r.knownKey}) — ใช้ค่าจากหน้าเว็บแทน`, "warn"); }
      await sleep(500); // เว้นระยะระหว่าง token
      return r.token;
    };
    const next = (this.mintChain || Promise.resolve()).catch(() => {}).then(run);
    this.mintChain = next.catch(() => {});
    return next;
  }

  // งานที่ต้อง mint reCAPTCHA เอง (rpc submit) เข้าคิวเดียวกับ mint() และเคารพช่วงพัก reCAPTCHA
  async serialMint(signal, fn) {
    const run = async () => {
      if (signal?.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
      const wait = (this.captchaCooldownUntil || 0) - Date.now();
      if (wait > 0) await sleep(wait, signal);
      const out = await fn();
      await sleep(500);
      return out;
    };
    const next = (this.mintChain || Promise.resolve()).catch(() => {}).then(run);
    this.mintChain = next.catch(() => {});
    return next;
  }
  // เส้นทางส่งวิดีโอ/ภาพ: settings.videoTransport = "rpc" | "rest" (ค่าเริ่มต้น rpc) — 17/9/2569 ภาพและอัปโหลดใช้เส้นเดียวกับวิดีโอ
  videoTransport() {
    const v = String(this.store.data.settings.videoTransport || "rpc").toLowerCase();
    return v === "rest" ? "rest" : "rpc";
  }
  // อัปโหลด/เจน/รอภาพ ตาม transport — rpc = batchexecute ในแท็บ Flow ผ่าน extension (mint token ในแท็บเอง, ทีละงานผ่าน serialMint)
  //   rest = aisandbox-pa ตรง (flow-client.mjs; ใช้ไม่ได้ตั้งแต่ Flow ย้ายภาพมา batchexecute — เก็บไว้สลับกลับได้)
  async uploadImage(sess, projectId, bytes, signal) {
    if (this.videoTransport() === "rpc") return this.serialMint(signal, () => flowRpc.uploadImage(this.registry, { projectId, bytes, signal }));
    return flow.uploadImageBytes(sess.accessToken, projectId, bytes, signal);
  }
  async generateImage(sess, { projectId, prompt, aspect = "portrait", referenceMediaIds = [], seed, signal }) {
    if (this.videoTransport() === "rpc") return this.serialMint(signal, () => flowRpc.generateImage(this.registry, { projectId, prompt, aspect, model: IMAGE_MODEL, referenceMediaIds, seed, signal }));
    const token = await this.mint(flow.RECAPTCHA_ACTION_IMAGE, projectId, signal);
    return flow.generateImage({ accessToken: sess.accessToken, projectId, recaptchaToken: token, prompt, aspect, model: IMAGE_MODEL, referenceMediaIds, seed, signal });
  }
  async waitForImage(sess, { projectId, checkpoint, signal, onTick }) {
    if (checkpoint.transport === "rpc" || (this.videoTransport() === "rpc" && !checkpoint.transport)) return flowRpc.waitForImage(this.registry, { projectId, checkpoint, signal, onTick });
    return flow.waitForImage({ cookieHeader: sess.cookieHeader, checkpoint, signal, onTick });
  }

  // refresh หน้า Flow (เพื่อ reCAPTCHA context ใหม่) — รวมคำขอซ้อนกันเป็นครั้งเดียว และไม่ refresh ถี่กว่า 45 วิ
  async refreshCaptcha(projectId, signal) {
    if (this.refreshing) return this.refreshing;
    if (Date.now() - (this.lastRefreshAt || 0) < 45_000) { await sleep(2_000 + Math.random() * 3_000, signal); return; }
    this.refreshing = this.registry.command(ACTION.FLOW_REFRESH_CAPTCHA, { projectId }, { timeoutMs: 150_000, signal })
      .catch((e) => this.log(`refreshCaptcha ล้มเหลว: ${e.message}`, "warn"))
      .finally(() => { this.refreshing = null; this.lastRefreshAt = Date.now(); });
    return this.refreshing;
  }

  fileFor(project, category, name) {
    const dir = path.join(this.mediaDir, project.orderNo, category);
    fs.mkdirSync(dir, { recursive: true });
    return { file: path.join(dir, name), url: `${this.mediaBaseUrl}/media/${encodeURIComponent(project.orderNo)}/${encodeURIComponent(category)}/${encodeURIComponent(name)}` };
  }

  async saveMedia(project, category, baseName, url, kind, signal) {
    this.captchaStrikes = 0; // มีงานผ่าน = reCAPTCHA ปกติแล้ว
    const dl = await flow.downloadMedia(url, kind, signal);
    const { file, url: localUrl } = this.fileFor(project, category, `${baseName}${dl.ext}`);
    fs.writeFileSync(file, dl.bytes);
    const durationSeconds = kind === "video" ? flow.mp4DurationSeconds(dl.bytes) : null;
    return { file, url: localUrl, bytes: dl.bytes.length, durationSeconds };
  }

  // แยกประเภทข้อผิดพลาด → ทำอะไรต่อ (ลำดับสำคัญ — ref1 §9)
  async recover(error, { projectId, signal, accepted }) {
    const msg = String(error?.message || error);
    const code = error?.code || "";
    if (code === "ABORTED" || signal.aborted) throw error;
    if (accepted && code === "MEDIA_GENERATION_STATUS_FAILED") return { action: "resubmit-new-seed", reason: error.reason || msg };
    // งานถูก Flow รับแล้ว แต่ poll/ดาวน์โหลดล้มเพราะ network/timeout → poll ต่อจาก checkpoint เดิม (ไม่ส่งซ้ำ ไม่เสียเครดิต)
    if (accepted && ["NETWORK", "EXT_TIMEOUT", "FLOW_SESSION_EXPIRED", "FLOW_SIGNED_OUT"].includes(code)) { if (code !== "NETWORK") await this.ensureSession(signal, true); await sleep(2_000, signal); return { action: "repoll", reason: `poll ล้มชั่วคราว (${msg.slice(0, 80)}) → poll ต่อจาก checkpoint เดิม` }; }
    if (accepted && code === "FLOW_ACCEPTED_UNRESOLVED") return { action: "repoll", reason: "ยังไม่พร้อม → poll ต่อ" };
    if (accepted) return { action: "fail", reason: `งานถูกรับแล้วแต่ยืนยันผลไม่ได้ ห้ามส่งซ้ำ: ${msg}` };
    if (code === "NETWORK" || /ECONNRESET|fetch failed|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(msg)) return { action: "retry-network", reason: `เน็ตสะดุด (${msg.slice(0, 80)})` };
    if (flow.isRecaptchaRejection(msg)) {
      this.captchaStrikes = (this.captchaStrikes || 0) + 1;
      this.captchaCooldownUntil = Date.now() + Math.min(120_000, 15_000 * this.captchaStrikes); // ทุกงานพักรวมกัน 15/30/45… วิ (สูงสุด 2 นาที)
      await this.refreshCaptcha(projectId, signal);
      return { action: "retry-captcha", reason: `reCAPTCHA ถูกปฏิเสธ (${msg.replace(/\s+/g, " ").slice(0, 140)}) → พัก ${Math.round((this.captchaCooldownUntil - Date.now()) / 1000)} วิ แล้วส่งใหม่ (ยังไม่เสียเครดิต)` };
    }
    if (code === "FLOW_SESSION_EXPIRED" || code === "FLOW_SIGNED_OUT" || /\b401\b/.test(msg)) { await this.ensureSession(signal, true); return { action: "retry", reason: "session หมดอายุ → harvest ใหม่" }; }
    if (code === "FLOW_RATE_LIMIT" || /\b429\b|resource_exhausted/i.test(msg)) { await sleep(3_000, signal); return { action: "retry", reason: "429 → รอแล้วลองใหม่" }; }
    if (/captcha|permission_denied|unusual activity|\b403\b/i.test(msg)) { await this.refreshCaptcha(projectId, signal); return { action: "retry", reason: `403 (${msg.replace(/\s+/g, " ").slice(0, 220)}) → refresh context` }; }
    if (code === "FLOW_CAPTCHA_FAILED" || code === "EXT_TIMEOUT") return { action: "retry", reason: msg };
    return { action: "retry", reason: msg };
  }

  // รัน step หนึ่ง (ภาพหรือวิดีโอ) พร้อม retry ในห้อง + เปิดห้องใหม่
  async runStep({ project, shot, kind, roomRef, signal, attempt }) {
    let inRoom = 0; let rooms = 0; let net = 0; let captcha = 0;
    for (;;) {
      const attemptRoom = roomRef.id;
      try {
        return await attempt(roomRef.id);
      } catch (error) {
        const accepted = error?.accepted === true;
        const r = await this.recover(error, { projectId: roomRef.id, signal, accepted });
        if (r.action === "fail") throw Object.assign(new Error(r.reason), { code: error?.code || "FLOW_STEP_FAILED" });
        if (r.action === "retry-captcha") {
          captcha += 1;
          if (captcha > 2) {
            throw Object.assign(new Error(`reCAPTCHA ปฏิเสธคำขอติดกัน (แท็บที่ mint: ${this.lastMint?.url || "?"}) — กด "ทำต่อจากที่ค้าง" เพื่อลองใหม่ได้ทันที`), { code: "FLOW_CAPTCHA_REJECTED" });
          }
          this.log(`ช็อต ${shot.n} ${kind}: ${r.reason} — แท็บที่ mint: ${this.lastMint?.url || "?"} · site key: ${this.lastMint?.siteKey || "?"} · รอ ${captcha * 20} วิ แล้วลองใหม่ ${captcha}/2 (ห้องเดิม)`, "warn", { projectId: project.id });
          this.progress(project, shot, kind, `captcha retry ${captcha}`);
          await sleep(captcha * 20_000 + Math.random() * 3_000, signal);
          continue;
        }
        if (r.action === "retry-network" && net < 5) { net += 1; this.log(`ช็อต ${shot.n} ${kind}: ${r.reason} → ลองส่งใหม่ทันที ${net}/5`, "warn", { projectId: project.id }); this.progress(project, shot, kind, `retry net ${net}`); await sleep(1_500 * net, signal); continue; }
        if (r.action === "repoll") {
          const step = shot[kind] || {};
          const limit = STUCK_LIMIT_MS[kind] || STUCK_LIMIT_MS.video;
          if (step.startedAt && Date.now() - step.startedAt > limit) {
            // auto-resume: งานค้างเกินกำหนด → ทิ้งงานเดิมที่ Flow เจนช็อตนี้ใหม่ (โมเดลฟรีไม่เสียเครดิต) แล้วไปช็อตถัดไปเหมือนทำต่อ
            step.resubmits = (step.resubmits || 0) + 1;
            if (step.resubmits > MAX_STUCK_RESUBMITS) throw Object.assign(new Error(`ช็อตค้างที่ Flow ซ้ำ ${MAX_STUCK_RESUBMITS} ครั้ง (${r.reason.slice(0, 80)}) — กด "เจนใหม่แล้วทำต่อ" หรือแก้ prompt`), { code: "FLOW_STUCK" });
            step.pendingMediaName = null; step.workflowId = null; step.startedAt = Date.now(); step.stage = "resume…";
            shot[`${kind}Seed`] = Math.floor(Math.random() * 1_000_000); shot[`${kind}Repolls`] = 0;
            this.log(`ช็อต ${shot.n} ${kind}: ค้างที่ Flow เกิน ${Math.round(limit / 60_000)} นาที → ทิ้งงานเดิม เจนช็อตนี้ใหม่ (ครั้งที่ ${step.resubmits}) แล้วทำช็อตถัดไปต่อ`, "warn", { projectId: project.id });
            this.progress(project, shot, kind, "resume…", { reason: "stuck" });
            this.store.saveSoon();
            continue;
          }
          this.log(`ช็อต ${shot.n} ${kind}: ${r.reason}`, "warn", { projectId: project.id });
          if ((shot[`${kind}Repolls`] = (shot[`${kind}Repolls`] || 0) + 1) > 30) throw Object.assign(new Error(`poll ซ้ำเกิน 30 ครั้ง: ${r.reason}`), { code: "FLOW_REPOLL_LIMIT" });
          continue;
        }
        if (r.action === "resubmit-new-seed") {
          shot[`${kind}Seed`] = Math.floor(Math.random() * 1_000_000);
          if (shot[kind]) { shot[kind].pendingMediaName = null; shot[kind].workflowId = null; } // ทิ้ง checkpoint ที่ Flow ปฏิเสธ ไม่งั้นจะ poll งานเดิมซ้ำ
          let note = "";
          if (kind === "video" && shot.video?.mode === "i2v" && !shot.videoForceR2V && !/AUDIO/i.test(r.reason)) { shot.videoForceR2V = true; note = " · I2V ถูกปฏิเสธ → สลับเป็น R2V สำหรับช็อตนี้"; }
          if (/AUDIO/i.test(r.reason)) note = " · เสียงถูกกรอง (AUDIO_FILTER) → seed ใหม่ โมเดลเดิม"; // ตัวกรองเสียง ไม่ใช่ปัญหาของโมเดล I2V
          this.log(`ช็อต ${shot.n} ${kind}: Flow ปฏิเสธแบบชัดเจน (${r.reason.slice(0, 120)}) → seed ใหม่แล้วส่งอีกครั้ง${note}`, "warn", { projectId: project.id });
        }
        inRoom += 1;
        this.progress(project, shot, kind, "retry", { attempt: inRoom, reason: r.reason });
        if (inRoom < MAX_RETRIES_IN_ROOM) { this.log(`ช็อต ${shot.n} ${kind} ล้มเหลว (${r.reason.slice(0, 140)}) — ลองใหม่ ${inRoom}/${MAX_RETRIES_IN_ROOM - 1} ในห้องเดิม`, "warn", { projectId: project.id }); await sleep(RETRY_DELAY_MS * inRoom, signal); continue; }
        if (roomRef.id !== attemptRoom) { inRoom = 0; this.log(`ช็อต ${shot.n} ${kind}: ห้องถูกสลับโดยงานอื่นแล้ว (${roomRef.id}) → ลองใหม่ในห้องนั้น`, "warn", { projectId: project.id }); continue; }
        if (rooms >= MAX_ROOMS || (project.runtime?.rooms || 0) >= MAX_ROOMS + 1) throw Object.assign(new Error(`เปิดห้อง Flow ครบ ${Math.max(rooms, project.runtime?.rooms || 0)} ห้องแล้วยังไม่ผ่าน: ${r.reason}`), { code: "FLOW_ROOM_LIMIT_REACHED" });
        rooms += 1; inRoom = 0;
        const s = await this.ensureSession(signal);
        const previous = roomRef.id;
        roomRef.id = await this.createRoom(project.title, signal);
        project.runtime.rooms = (project.runtime.rooms || 0) + 1;
        project.runtime.flowProjectId = roomRef.id;
        project.runtime.roomNote = `สลับห้องที่ช็อต ${shot.n} (${r.reason.slice(0, 60)})`;
        this.log(`เปิดห้อง Flow ใหม่ ${roomRef.id} (เดิม ${previous}) เพราะ ${r.reason.slice(0, 100)}`, "warn", { projectId: project.id });
        await roomRef.onSwitch?.(roomRef.id);
      }
    }
  }

  // จำนวนงานที่ยิงพร้อมกันในห้อง Flow เดียว (ภาพ: sheet/ฉาก/storyboard · วิดีโอ) — ตั้งค่าได้ที่ settings.parallelImages / parallelVideos
  parallel(kind, project = null) {
    const v = Number(project?.[kind === "video" ? "parallelVideos" : "parallelImages"] || this.store.data.settings[kind === "video" ? "parallelVideos" : "parallelImages"]);
    // "พร้อมกัน N" ในหน้าคิว (settings.concurrency) เป็นเพดานรวม — เลือก 1 = ทำทีละงานจริง ๆ ไม่ว่าจะตั้งยิงขนานภาพ/วิดีโอไว้เท่าไร
    const lanes = Math.max(1, Number(this.store.data.settings.concurrency) || 1);
    return Math.max(1, Math.min(kind === "video" ? 10 : 20, v || 3, lanes));
  }

  // รันงานหลายชิ้นพร้อมกันเป็น wave ละ `limit` ชิ้น — รอให้ทั้ง wave จบก่อน แล้วโยน error แรก (ถ้ามี)
  async waves(items, limit, fn) {
    const list = [...items];
    for (let i = 0; i < list.length; i += limit) {
      const chunk = list.slice(i, i + limit);
      const results = await Promise.allSettled(chunk.map((it, k) => fn(it, i + k)));
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    }
  }

  progress(project, shot, kind, stage, extra = {}) {
    if (kind === "character") { project.runtime = project.runtime || {}; project.runtime.characterStage = stage; }
    if (kind === "location") { project.runtime = project.runtime || {}; project.runtime.locationStage = stage; }
    if (shot && shot.id) {
      const step = shot[kind] || (shot[kind] = { status: "running", startedAt: Date.now() });
      step.stage = stage; step.ms = Date.now() - (step.startedAt || Date.now());
      Object.assign(step, extra);
    }
    this.onProgress?.({ projectId: project.id, shotId: shot?.id || null, kind, stage, ...extra });
  }

  // ---------------------------------------------------------------- character sheet (ห้องเฉพาะสำหรับตัวละคร)
  async generateCharacterSheet(character, signal) {
    const s = await this.ensureSession(signal);
    if (!this.characterRoomId) this.characterRoomId = await this.createRoom(CHARACTER_ROOM_TITLE, signal);
    const projectId = this.characterRoomId;
    const prompt = buildCharacterSheetPrompt(character);
    let referenceMediaIds = [];
    if (character.referenceFile && fs.existsSync(character.referenceFile)) referenceMediaIds = [await this.uploadImage(s, projectId, fs.readFileSync(character.referenceFile), signal)];
    const accepted = await this.generateImage(s, { projectId, prompt, aspect: "threeFour", referenceMediaIds, signal });
    const done = await this.waitForImage(s, { projectId: projectId, checkpoint: accepted, signal });
    const dl = await flow.downloadMedia(done.url, "image", signal);
    const dir = path.join(this.mediaDir, "characters"); fs.mkdirSync(dir, { recursive: true });
    const name = `${character.id}-${Date.now()}${dl.ext}`;
    fs.writeFileSync(path.join(dir, name), dl.bytes);
    return { sheetUrl: `${this.mediaBaseUrl}/media/characters/${encodeURIComponent(name)}`, sheetFile: path.join(dir, name), sheetMediaId: done.mediaId, sheetProjectId: projectId };
  }

  characterFile(c) {
    const stored = c.characterId ? this.store.data.characters.find((x) => x.id === c.characterId) : null;
    const file = stored?.sheetFile || c.sheetFile;
    return file && fs.existsSync(file) ? file : null;
  }

  // ทุกตัวละครของโปรเจกต์ต้องมี sheet ก่อนเริ่มช็อต: มีไฟล์แล้ว → อัปโหลดเข้าห้อง; ยังไม่มี → สร้างในห้องนี้ (mediaId ใช้ได้ทันที) แล้วเก็บเข้าคลัง
  async ensureProjectCharacters(project, roomId, signal, charRefs, forceNames = new Set()) {
    const s = await this.ensureSession(signal);
    // เติมตัวละครที่ถูกอ้างในช็อตแต่ไม่อยู่ในรายการ
    const names = new Set((project.characters || []).map((c) => c.name));
    for (const sh of project.shots) for (const n of sh.characters || []) if (n && !names.has(n)) { names.add(n); (project.characters ||= []).push({ characterId: null, name: n, look: "", voice: "" }); }
    await this.waves(project.characters || [], this.parallel("image", project), async (c) => {
      const itemKey = `${project.id}#chars:${c.name}`;
      const { signal: sig, done: itemDone } = this.itemSignal(itemKey, signal);
      (project.runtime.busyItems ||= []).push(itemKey); this.onProgress?.({ projectId: project.id, shotId: null, kind: "item", stage: "start" });
      try {
      if (sig.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
      const file = forceNames.has(c.name) ? null : this.characterFile(c); // force = ไม่ชอบดีไซน์ → เจน sheet ใหม่ทับของเดิม
      if (file) {
        this.progress(project, null, "character", `อัปโหลด sheet ${c.name}`);
        charRefs.set(c.name, await this.uploadImage(s, roomId, fs.readFileSync(file), sig));
        return;
      }
      this.progress(project, null, "character", `สร้าง sheet ${c.name}…`);
      this.log(`สร้าง character sheet "${c.name}" ในห้อง ${roomId}`, "info", { projectId: project.id });
      const prompt = buildCharacterSheetPrompt({ ...c, style: project.imageStyle }, project);
      const result = await this.runStep({ project, shot: { n: `ตัวละคร ${c.name}` }, kind: "image", roomRef: { id: roomId }, signal: sig, attempt: async (rid) => {
        const sess = await this.ensureSession(sig);
        const accepted = await this.generateImage(sess, { projectId: rid, prompt, aspect: "threeFour", signal: sig });
        try {
          const done = await this.waitForImage(sess, { projectId: rid, checkpoint: accepted, signal: sig });
          const dl = await flow.downloadMedia(done.url, "image", sig);
          const dir = path.join(this.mediaDir, "characters"); fs.mkdirSync(dir, { recursive: true });
          const existing = c.characterId ? null : this.store.data.characters.find((x) => x.name.trim().toLowerCase() === String(c.name).trim().toLowerCase());
          const id = c.characterId || existing?.id || newId("chr");
          const name = `${id}-${Date.now()}${dl.ext}`;
          fs.writeFileSync(path.join(dir, name), dl.bytes);
          return { id, mediaId: done.mediaId, sheetFile: path.join(dir, name), sheetUrl: `${this.mediaBaseUrl}/media/characters/${encodeURIComponent(name)}`, roomId: rid };
        } catch (error) { error.accepted = true; throw error; }
      } });
      // เก็บเข้าคลัง (สร้างรายการใหม่ถ้ายังไม่มี) และผูกกับโปรเจกต์
      let stored = this.store.data.characters.find((x) => x.id === result.id);
      if (!stored) { stored = { id: result.id, name: c.name, look: c.look || "", size: c.size || "", palette: c.palette || "", style: project.imageStyle || DEFAULT_IMAGE_STYLE, voice: c.voice || "", createdAt: new Date().toISOString() }; this.store.data.characters.push(stored); }
      Object.assign(stored, { sheetFile: result.sheetFile, sheetUrl: result.sheetUrl, sheetMediaId: result.mediaId, sheetProjectId: result.roomId, updatedAt: new Date().toISOString() });
      c.characterId = stored.id; c.sheetUrl = result.sheetUrl; c.sheetFile = result.sheetFile;
      if (result.roomId === roomId) charRefs.set(c.name, result.mediaId);
      else charRefs.set(c.name, await this.uploadImage(s, roomId, fs.readFileSync(result.sheetFile), sig));
      this.store.saveSoon();
      this.log(`character sheet "${c.name}" เสร็จ → ${result.sheetUrl}`, "info", { projectId: project.id });
      } catch (e) {
        if (e?.code === "ABORTED" && !signal.aborted) { this.log(`ข้าม "${c.name}" — ผู้ใช้กดหยุดเฉพาะชิ้นนี้`, "warn", { projectId: project.id }); return; }
        throw e;
      } finally { itemDone(); project.runtime.busyItems = (project.runtime.busyItems || []).filter((k) => k !== itemKey); this.onProgress?.({ projectId: project.id, shotId: null, kind: "item", stage: "done" }); }
    });
    this.progress(project, null, "character", "done");
  }

  // ภาพฉากอ้างอิง (location plate) ต่อสถานที่ที่ใช้ ≥ 2 ช็อต: มีไฟล์แล้ว → อัปโหลดเข้าห้อง; ยังไม่มี → สร้างในห้องนี้ (ฟรี, NARWHAL) แล้วเก็บไว้กับโปรเจกต์
  async ensureProjectLocations(project, roomId, signal, locRefs, { keys = null, force = false } = {}) {
    const s = await this.ensureSession(signal);
    const mode = project.locationPlates || this.store.data.settings.locationPlates || "multi";
    // keys = สร้างเฉพาะสถานที่ที่เลือก (แม้ใช้ช็อตเดียว); force = เจนใหม่ทับของเดิม (ไม่ชอบดีไซน์)
    // โหมดอัตโนมัติ (ตอนเจน): สถานที่ที่ใช้ ≥ 2 ช็อต + สถานที่ที่ผู้ใช้สร้างภาพไว้แล้ว (แม้ใช้ช็อตเดียว) → อัปโหลดแนบให้ด้วย
    const all = projectLocations(project);
    const groups = keys ? all.filter((g) => keys.includes(g.key)) : (() => { const need = locationsNeedingPlates(project, mode); for (const g of all) if (!need.some((n) => n.key === g.key) && g.file && fs.existsSync(g.file)) need.push(g); return need; })();
    project.locations = project.locations || [];
    await this.waves(groups, this.parallel("image", project), async (g) => {
      const itemKey = `${project.id}#locs:${g.key}`;
      const { signal: sig, done: itemDone } = this.itemSignal(itemKey, signal);
      (project.runtime.busyItems ||= []).push(itemKey); this.onProgress?.({ projectId: project.id, shotId: null, kind: "item", stage: "start" });
      try {
      if (sig.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
      let loc = project.locations.find((l) => l.key === g.key);
      if (!loc) { loc = { key: g.key, name: g.name, look: g.look || "" }; project.locations.push(loc); }
      if (!force && loc.file && fs.existsSync(loc.file)) {
        this.progress(project, null, "location", `อัปโหลดฉาก ${loc.name}`);
        try { locRefs.set(g.key, await this.uploadImage(s, roomId, fs.readFileSync(loc.file), sig)); }
        catch (e) { this.log(`อัปโหลดภาพฉาก "${loc.name}" ไม่ได้: ${e.message}`, "warn", { projectId: project.id }); }
        return;
      }
      this.progress(project, null, "location", `สร้างฉากอ้างอิง ${loc.name}…`);
      this.log(`สร้างภาพฉากอ้างอิง "${loc.name}" (ใช้ในช็อต ${g.shots.join(", ")}) ในห้อง ${roomId}`, "info", { projectId: project.id });
      const prompt = buildLocationPlatePrompt(loc, project);
      const aspect = project.aspect === "16:9" ? "landscape" : "portrait";
      const idx = project.locations.indexOf(loc) + 1;
      const result = await this.runStep({ project, shot: { n: `ฉาก ${loc.name}` }, kind: "image", roomRef: { id: roomId }, signal: sig, attempt: async (rid) => {
        const sess = await this.ensureSession(sig);
        const accepted = await this.generateImage(sess, { projectId: rid, prompt, aspect, signal: sig });
        try {
          const done = await this.waitForImage(sess, { projectId: rid, checkpoint: accepted, signal: sig });
          const saved = await this.saveMedia(project, "locations", `loc-${String(idx).padStart(2, "0")}-${Date.now()}`, done.url, "image", sig);
          return { mediaId: done.mediaId, file: saved.file, url: saved.url, roomId: rid };
        } catch (error) { error.accepted = true; throw error; }
      } });
      Object.assign(loc, { file: result.file, url: result.url, mediaId: result.mediaId, roomId: result.roomId, at: new Date().toISOString() });
      if (result.roomId === roomId) locRefs.set(g.key, result.mediaId);
      else { try { locRefs.set(g.key, await this.uploadImage(s, roomId, fs.readFileSync(result.file), sig)); } catch { /* ไม่มี ref ก็เจนต่อได้ */ } }
      this.store.saveSoon();
      this.log(`ภาพฉากอ้างอิง "${loc.name}" เสร็จ → ${loc.url}`, "info", { projectId: project.id });
      } catch (e) {
        if (e?.code === "ABORTED" && !signal.aborted) { this.log(`ข้าม "${g.name}" — ผู้ใช้กดหยุดเฉพาะชิ้นนี้`, "warn", { projectId: project.id }); return; }
        throw e;
      } finally { itemDone(); project.runtime.busyItems = (project.runtime.busyItems || []).filter((k) => k !== itemKey); this.onProgress?.({ projectId: project.id, shotId: null, kind: "item", stage: "done" }); }
    });
    this.progress(project, null, "location", "done");
  }

  // ภาพอ้างอิง prop (set piece) ต่อชิ้น: มีไฟล์แล้ว → อัปโหลดเข้าห้อง; ยังไม่มี → สร้างในห้องนี้ (ฟรี, NARWHAL) — แนบให้ storyboard ทุกช็อตที่ใช้ชิ้นนั้น
  async ensureProjectProps(project, roomId, signal, propRefs, { keys = null, force = false } = {}) {
    const s = await this.ensureSession(signal);
    const all = projectProps(project);
    const groups = keys ? all.filter((g) => keys.includes(g.key)) : all.filter((g) => g.shots.length >= 1 || (g.file && fs.existsSync(g.file)));
    project.props = project.props || [];
    await this.waves(groups, this.parallel("image", project), async (g) => {
      const itemKey = `${project.id}#props:${g.key}`;
      const { signal: sig, done: itemDone } = this.itemSignal(itemKey, signal);
      (project.runtime.busyItems ||= []).push(itemKey); this.onProgress?.({ projectId: project.id, shotId: null, kind: "item", stage: "start" });
      try {
      if (sig.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
      let prop = project.props.find((x) => x.key === g.key);
      if (!prop) { prop = { key: g.key, name: g.name, look: g.look || "", palette: g.palette || "", size: g.size || "", scene: g.scene || "" }; project.props.push(prop); }
      if (!force && prop.file && fs.existsSync(prop.file)) {
        this.progress(project, null, "location", `อัปโหลด prop ${prop.name}`);
        try { propRefs.set(g.key, await this.uploadImage(s, roomId, fs.readFileSync(prop.file), sig)); }
        catch (e) { this.log(`อัปโหลดภาพ prop "${prop.name}" ไม่ได้: ${e.message}`, "warn", { projectId: project.id }); }
        return;
      }
      this.progress(project, null, "location", `สร้างภาพอ้างอิง prop ${prop.name}…`);
      this.log(`สร้างภาพอ้างอิง prop "${prop.name}" (ใช้ในช็อต ${g.shots.join(", ") || "-"}) ในห้อง ${roomId}`, "info", { projectId: project.id });
      const prompt = buildPropPlatePrompt(prop, project);
      const aspect = project.aspect === "16:9" ? "landscape" : "portrait";
      const idx = project.props.indexOf(prop) + 1;
      const result = await this.runStep({ project, shot: { n: `prop ${prop.name}` }, kind: "image", roomRef: { id: roomId }, signal: sig, attempt: async (rid) => {
        const sess = await this.ensureSession(sig);
        const accepted = await this.generateImage(sess, { projectId: rid, prompt, aspect, signal: sig });
        try {
          const done = await this.waitForImage(sess, { projectId: rid, checkpoint: accepted, signal: sig });
          const saved = await this.saveMedia(project, "props", `prop-${String(idx).padStart(2, "0")}-${Date.now()}`, done.url, "image", sig);
          return { mediaId: done.mediaId, file: saved.file, url: saved.url, roomId: rid };
        } catch (error) { error.accepted = true; throw error; }
      } });
      Object.assign(prop, { file: result.file, url: result.url, mediaId: result.mediaId, roomId: result.roomId, at: new Date().toISOString() });
      if (result.roomId === roomId) propRefs.set(g.key, result.mediaId);
      else { try { propRefs.set(g.key, await this.uploadImage(s, roomId, fs.readFileSync(result.file), sig)); } catch { /* ไม่มี ref ก็เจนต่อได้ */ } }
      this.store.saveSoon();
      this.log(`ภาพอ้างอิง prop "${prop.name}" เสร็จ → ${prop.url}`, "info", { projectId: project.id });
      } catch (e) {
        if (e?.code === "ABORTED" && !signal.aborted) { this.log(`ข้าม prop "${g.name}" — ผู้ใช้กดหยุดเฉพาะชิ้นนี้`, "warn", { projectId: project.id }); return; }
        throw e;
      } finally { itemDone(); project.runtime.busyItems = (project.runtime.busyItems || []).filter((k) => k !== itemKey); this.onProgress?.({ projectId: project.id, shotId: null, kind: "item", stage: "done" }); }
    });
  }

  // สร้าง sheet ของทุกตัวในโปรเจกต์ล่วงหน้า (ปุ่มในตาราง Shot) — ใช้ห้องของโปรเจกต์ถ้ามี ไม่งั้นเปิดห้องให้
  // ห้อง Flow ของโปรเจกต์ (สร้างครั้งเดียวแม้ตัวละครกับฉากถูกสั่งพร้อมกัน — ล็อกต่อโปรเจกต์)
  async ensureProjectRoom(project, signal) {
    this.roomLocks = this.roomLocks || new Map();
    const prev = this.roomLocks.get(project.id) || Promise.resolve();
    const task = prev.catch(() => {}).then(async () => {
      const s = await this.ensureSession(signal);
      project.runtime = project.runtime || { rooms: 0, retries: 0 };
      if (project.runtime.flowProjectId && project.runtime.flowAccount && project.runtime.flowAccount !== s.email) { project.runtime.flowProjectId = ""; }
      if (!project.runtime.flowProjectId) { project.runtime.flowProjectId = await this.createRoom(project.title, signal); project.runtime.rooms = 1; project.runtime.flowAccount = this.session?.email || null; }
      return project.runtime.flowProjectId;
    });
    this.roomLocks.set(project.id, task);
    return task;
  }

  // signal ต่อชิ้นงาน (ตัวละคร 1 ตัว / ฉาก 1 แห่ง) ผูกกับ signal ของงานทั้งชุด → กดหยุดเฉพาะชิ้นได้โดยชิ้นอื่นทำต่อ
  itemSignal(key, parent) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (parent?.aborted) ctrl.abort(); else parent?.addEventListener?.("abort", onAbort, { once: true });
    (this.itemAborts ||= new Map()).set(key, ctrl);
    return { signal: ctrl.signal, done: () => { this.itemAborts.delete(key); parent?.removeEventListener?.("abort", onAbort); } };
  }
  stopItem(key) { const c = this.itemAborts?.get(key); if (!c) return false; c.abort(); return true; }

  // งานเสริมของโปรเจกต์ (สร้างตัวละคร/ฉาก) ใช้ key แยกจากคิวหลัก: `${projectId}#chars` / `${projectId}#locs`
  busy(projectId) { return [...this.active.keys()].some((k) => k === projectId || k.startsWith(`${projectId}#`)); }

  async generateProjectCharacters(project, signal, forceNames = new Set()) {
    await this.ensureProjectRoom(project, signal);
    await this.registry.command(ACTION.FLOW_ENSURE_TAB, { projectId: project.runtime.flowProjectId, activate: true }, { timeoutMs: 120_000, signal });
    const refs = new Map();
    await this.ensureProjectCharacters(project, project.runtime.flowProjectId, signal, refs, forceNames);
    return [...refs.keys()];
  }

  // สร้าง/เจนใหม่ภาพฉากอ้างอิงตอนนี้เลย (ไม่ต้องรอส่งคิว): keys = เฉพาะที่เลือก, force = ทับของเดิม
  async generateProjectLocations(project, signal, { keys = null, force = false } = {}) {
    await this.ensureProjectRoom(project, signal);
    await this.registry.command(ACTION.FLOW_ENSURE_TAB, { projectId: project.runtime.flowProjectId, activate: true }, { timeoutMs: 120_000, signal });
    const refs = new Map();
    await this.ensureProjectLocations(project, project.runtime.flowProjectId, signal, refs, { keys, force });
    const propRefs = new Map();
    await this.ensureProjectProps(project, project.runtime.flowProjectId, signal, propRefs, { keys, force });
    return [...refs.keys(), ...propRefs.keys()];
  }

  // ---------------------------------------------------------------- queue / lanes
  enqueue(project) {
    if (this.busy(project.id) || this.queue.some((p) => p.id === project.id)) return;
    this.queue.push(project);
    void this.drain();
  }

  async drain() {
    const max = Math.max(1, Number(this.store.data.settings.concurrency) || 1);
    while (this.queue.length && this.active.size < max) {
      const project = this.queue.shift();
      const controller = new AbortController();
      this.active.set(project.id, controller);
      this.runProject(project, controller.signal).finally(() => { this.active.delete(project.id); void this.drain(); });
    }
  }

  stop(projectId = null) {
    const ids = projectId ? [projectId] : [...this.active.keys()];
    for (const id of ids) this.active.get(id)?.abort();
    this.queue = projectId ? this.queue.filter((p) => p.id !== projectId) : [];
    return ids.length;
  }

  get running() { return this.active.size > 0 || this.queue.length > 0; }

  // abort โปรเจกต์แล้วรอให้ runProject จบจริง (ใช้ก่อน resume ช็อต) — คืน true ถ้าเคยรันอยู่
  async stopAndWait(projectId, timeoutMs = 20_000) {
    if (!this.active.has(projectId)) { this.queue = this.queue.filter((p) => p.id !== projectId); return false; }
    this.stop(projectId);
    const t0 = Date.now();
    while (this.active.has(projectId) && Date.now() - t0 < timeoutMs) await sleep(150);
    return true;
  }

  // ---------------------------------------------------------------- project pipeline
  async runProject(project, signal) {
    const startedAt = Date.now();
    // ไม่บังคับพักหลัง reCAPTCHA ถูกปฏิเสธ — ผู้ใช้กด Run/ทำต่อ ได้ทันทีเสมอ
    project.status = "generating";
    project.runtime = project.runtime || { rooms: 0, retries: 0 };
    project.runtime.rooms = project.runtime.flowProjectId ? 1 : 0; // นับห้องต่อรอบรัน (เพดานเปิดห้องใหม่ต่อรอบ = MAX_ROOMS)
    project.error = null;
    this.progress(project, null, "project", "start");
    try {
      const s = await this.ensureSession(signal);
      if (project.runtime.flowProjectId && project.runtime.flowAccount && project.runtime.flowAccount !== s.email) {
        this.log(`ห้อง Flow เดิมเป็นของบัญชี ${mask(project.runtime.flowAccount)} แต่ตอนนี้ใช้ ${mask(s.email)} → เปิดห้องใหม่ (ภาพที่มีอยู่ถูกอัปโหลดซ้ำ ไม่เจนใหม่)`, "warn", { projectId: project.id });
        project.runtime.flowProjectId = ""; project.runtime.roomNote = `สลับบัญชีเป็น ${mask(s.email)}`;
      }
      const roomRef = { id: project.runtime.flowProjectId || "" };
      if (!roomRef.id) { roomRef.id = await this.createRoom(project.title, signal); project.runtime.flowProjectId = roomRef.id; project.runtime.rooms = 1; project.runtime.flowAccount = this.session?.email || null; this.log(`เปิดห้อง Flow ${roomRef.id} สำหรับ "${project.title}"`, "info", { projectId: project.id }); }
      await this.registry.command(ACTION.FLOW_ENSURE_TAB, { projectId: roomRef.id, activate: true }, { timeoutMs: 120_000, signal }); // เด้งแท็บ Flow ขึ้นตอนเริ่มเจน

      // ---- ขั้นตัวละคร (ก่อนทุกช็อตเสมอ): ทุกตัวต้องมี character sheet — สร้างในห้องนี้ถ้ายังไม่มี แล้วแนบเป็น reference ทุกช็อต
      const charRefs = new Map(); // name -> mediaId ในห้องปัจจุบัน
      for (const sh of project.shots) {
        if (sh.status === "done" && sh.video?.file && fs.existsSync(sh.video.file)) continue;
        // ข้อมูลขั้นเก่าที่ไฟล์หายหรือค้าง (retry/failed) → ล้างทิ้ง ไม่ให้ค้างโชว์ "retry 2971s" ในคิว
        if (sh.image && !(sh.image.status === "done" && sh.image.file && fs.existsSync(sh.image.file))) sh.image = null;
        if (sh.video && !(sh.video.status === "done" && sh.video.file && fs.existsSync(sh.video.file))) sh.video = null;
        if (sh.prepFocus) sh.prep = "รอเจนภาพ · กำลังอัปโหลด/สร้างตัวละครและฉาก…"; // เฉพาะช็อตที่กด "เจนใหม่แล้วทำต่อ" (ไม่ใส่ทุกช็อต — animation กินแรม)
      }
      this.onProgress?.({ projectId: project.id, shotId: null, kind: "project", stage: "prep" });
      await this.ensureProjectCharacters(project, roomRef.id, signal, charRefs);
      // ---- ขั้นสถานที่: ภาพฉากอ้างอิงต่อสถานที่ (ใช้ ≥ 2 ช็อต) แนบให้ storyboard ทุกช็อตในที่นั้น → ฉากเดียวกันหน้าตาเหมือนกันทุกคลิป
      const locRefs = new Map(); // locationKey -> mediaId ในห้องปัจจุบัน
      await this.ensureProjectLocations(project, roomRef.id, signal, locRefs);
      const propRefs = new Map(); // propKey -> mediaId ในห้องปัจจุบัน
      await this.ensureProjectProps(project, roomRef.id, signal, propRefs);
      const uploadRefs = async (roomId) => {
        charRefs.clear(); locRefs.clear(); propRefs.clear();
        for (const x of project.props || []) {
          if (!(x.file && fs.existsSync(x.file))) continue;
          try { propRefs.set(x.key, await this.uploadImage(s, roomId, fs.readFileSync(x.file), signal)); }
          catch (e) { this.log(`อัปโหลดภาพ prop "${x.name}" ไม่ได้: ${e.message}`, "warn", { projectId: project.id }); }
        }
        for (const c of project.characters || []) {
          const file = this.characterFile(c);
          if (!file) continue;
          try { charRefs.set(c.name, await this.uploadImage(s, roomId, fs.readFileSync(file), signal)); }
          catch (e) { this.log(`อัปโหลด sheet ของ ${c.name} ไม่ได้: ${e.message}`, "warn", { projectId: project.id }); }
        }
        for (const l of project.locations || []) {
          if (!(l.file && fs.existsSync(l.file))) continue;
          try { locRefs.set(l.key, await this.uploadImage(s, roomId, fs.readFileSync(l.file), signal)); }
          catch (e) { this.log(`อัปโหลดภาพฉาก "${l.name}" ไม่ได้: ${e.message}`, "warn", { projectId: project.id }); }
        }
      };
      roomRef.onSwitch = uploadRefs;
      const aspect = project.aspect === "16:9" ? "landscape" : "portrait";

      const par = this.parallel("image", project);
      const parVideo = this.parallel("video", project);
      const pending = project.shots.filter((shot) => !(shot.status === "done" && shot.video?.file && fs.existsSync(shot.video.file)));
      const modelOf = (shot) => resolveShotModel(project.videoFamily, shot.sec, project.videoMode || this.store.data.settings.videoMode || "i2v");
      const tagShot = (shot, fn) => fn().catch((error) => { if (error && typeof error === "object" && !error.shotId) error.shotId = shot.id; throw error; });

      // ---- ภาพ storyboard (checkpoint: shot.image) — ยิงพร้อมกันครั้งละ `par` ช็อตในห้องเดียว
      const imageStep = async (shot) => {
        const locRef = locRefs.get(locationKey(shot.scene)) || null;
        const model = modelOf(shot);
        // เฟรมของช็อตก่อนหน้าใช้เป็น reference ได้เฉพาะโหมดทีละช็อต (par = 1) — แบบขนานยังไม่มีเฟรมก่อนหน้า
        const prevShot = Math.min(par, parVideo) === 1 ? (project.shots[project.shots.indexOf(shot) - 1] || null) : null;
        if (shot.image?.status === "done" && shot.image.file && fs.existsSync(shot.image.file) && shot.image.roomId !== roomRef.id) {
          // ภาพมีอยู่แล้วแต่อยู่คนละห้อง/บัญชี → อัปโหลดไฟล์เดิมเข้าห้องนี้ (mediaId ข้ามห้องไม่ได้) ไม่ต้องเจนใหม่
          const sess = await this.ensureSession(signal);
          shot.image.mediaId = await this.uploadImage(sess, roomRef.id, fs.readFileSync(shot.image.file), signal);
          shot.image.roomId = roomRef.id;
          this.store.saveSoon();
        }
        if (shot.image?.status === "done" && shot.image.file && fs.existsSync(shot.image.file) && shot.image.roomId === roomRef.id) return;
        shot.image = { status: "running", startedAt: Date.now() };
        const image = await this.runStep({ project, shot, kind: "image", roomRef, signal, attempt: async (roomId) => {
          const sess = await this.ensureSession(signal);
          const refs = shotCharacters(project, shot).map((c) => charRefs.get(c.name)).filter(Boolean);
          if (locRef) refs.push(locRef); // ภาพฉากอ้างอิง (prompt อ้างเป็น reference image N+1)
          const attachedProps = [];
          for (const pr of shotProps(project, shot)) { const ref = propRefs.get(pr.key); if (ref) { refs.push(ref); attachedProps.push(pr.key); } }
          const prevRef = prevShot?.image?.status === "done" && prevShot.image.roomId === roomId && prevShot.image.mediaId ? prevShot.image.mediaId : null;
          if (prevRef) refs.push(prevRef);
          const prompts = buildShotPrompts(project, shot, { locationPlate: Boolean(locRef), propPlates: attachedProps, prevFrame: Boolean(prevRef), mode: model.mode });
          if (!refs.length && charRefs.size) this.log(`ช็อต ${shot.n}: ชื่อตัวละครในช็อตไม่ตรงกับตัวละครของโปรเจกต์ (${(shot.characters || []).join(", ") || "-"}) — ไม่มี sheet แนบ`, "warn", { projectId: project.id });
          let checkpoint = shot.image.pendingMediaName && shot.image.roomId === roomId ? { pendingMediaName: shot.image.pendingMediaName, mediaId: shot.image.mediaId, transport: shot.image.transport || "rest" } : null;
          if (!checkpoint) {
            this.progress(project, shot, "image", "mint captcha…");
            checkpoint = await this.generateImage(sess, { projectId: roomId, prompt: prompts.imagePrompt, aspect, referenceMediaIds: refs, seed: shot.imageSeed, signal });
            Object.assign(shot.image, { pendingMediaName: checkpoint.pendingMediaName, mediaId: checkpoint.mediaId, roomId, seed: checkpoint.seed, transport: checkpoint.transport || "rest" });
            this.store.saveSoon();
          }
          try {
            this.progress(project, shot, "image", "poll…");
            const done = await this.waitForImage(sess, { projectId: roomId, checkpoint, signal, onTick: () => this.progress(project, shot, "image", "poll…") });
            this.progress(project, shot, "image", "download…");
            const saved = await this.saveMedia(project, "storyboard", `shot-${String(shot.n).padStart(2, "0")}-${Date.now()}`, done.url, "image", signal);
            return { mediaId: done.mediaId, url: saved.url, file: saved.file, roomId };
          } catch (error) { error.accepted = true; throw error; }
        } });
        Object.assign(shot.image, image, { status: "done", ms: Date.now() - shot.image.startedAt, stage: "done" });
        this.log(`ช็อต ${shot.n} · ภาพ storyboard เสร็จ ${Math.round(shot.image.ms / 1000)}s`, "info", { projectId: project.id });
        this.store.saveSoon(); this.onProgress?.({ projectId: project.id, shotId: shot.id, kind: "image", stage: "done" });
      };

      // ---- วิดีโอจากภาพ storyboard (checkpoint: shot.video) — I2V เป็นค่าเริ่มต้น, ยิงพร้อมกันครั้งละ `parVideo`
      const videoStep = async (shot) => {
        const locRef = locRefs.get(locationKey(shot.scene)) || null;
        const model = modelOf(shot);
        if (shot.video?.status === "done" && shot.video.file && fs.existsSync(shot.video.file)) return;
        shot.video = { status: "running", startedAt: Date.now(), model: model.model, mode: model.mode, seconds: model.seconds };
        const video = await this.runStep({ project, shot, kind: "video", roomRef, signal, attempt: async (roomId) => {
          const sess = await this.ensureSession(signal);
          // ถ้าสลับห้อง ภาพต้องถูกอัปโหลดใหม่เข้าห้องนี้ (mediaId ข้ามห้องไม่ได้)
          let imageMediaId = shot.image.mediaId;
          if (shot.image.roomId !== roomId) { imageMediaId = await this.uploadImage(sess, roomId, fs.readFileSync(shot.image.file), signal); shot.image.mediaId = imageMediaId; shot.image.roomId = roomId; shot.video.pendingMediaName = null; }
          // transport: "rpc" (ค่าเริ่มต้น) = batchexecute ในแท็บ Flow ผ่าน extension (flow-rpc.mjs) · "rest" = aisandbox-pa ตรง (flow-client.mjs; ถูก 403 reCAPTCHA ตั้งแต่ 14/9/2569)
          const transport = this.videoTransport();
          let checkpoint = shot.video.pendingMediaName && shot.video.roomId === roomId ? { pendingMediaName: shot.video.pendingMediaName, transport: shot.video.transport || "rest" } : null;
          if (!checkpoint) {
            // I2V (Frames to Video): storyboard = เฟรมแรกจริง; ถ้า Flow ปฏิเสธโมเดล I2V → R2V ด้วย storyboard เป็น reference
            const useI2V = model.mode === "i2v" && !shot.videoForceR2V;
            const videoModel = useI2V ? model.model : (model.fallback || model.model);
            const prompts = buildShotPrompts(project, shot, { locationPlate: Boolean(locRef), mode: useI2V ? "i2v" : "r2v" });
            if (transport === "rpc") {
              // mint + submit ทำในแท็บ Flow ทีเดียว (ห่างกัน < 1 วิ เหมือนกดมือ) — เข้าคิวเดียวกับ mint() เพื่อไม่ให้หลายงานแย่งแท็บพร้อมกัน
              const crop = useI2V ? flowRpc.cropForFile(shot.image.file, aspect === "landscape" ? "landscape" : "portrait") : null;
              this.progress(project, shot, "video", `mint + submit ${useI2V ? "I2V" : "R2V"} (ในแท็บ Flow)…`);
              checkpoint = await this.serialMint(signal, () => flowRpc.submitVideo(this.registry, { mode: useI2V ? "i2v" : "r2v", prompt: prompts.videoPrompt, model: videoModel, aspect: aspect === "landscape" ? "landscape" : "portrait", imageMediaId, crop, projectId: roomId, signal }));
              this.lastMint = { url: checkpoint.mintUrl || "", onProject: true, at: Date.now() };
              Object.assign(shot.video, { pendingMediaName: checkpoint.pendingMediaName, workflowId: checkpoint.workflowId, roomId, seed: null, mode: useI2V ? "i2v" : "r2v", model: videoModel, transport: "rpc" });
            } else {
              this.progress(project, shot, "video", "mint captcha…");
              const token = await this.mint(flow.RECAPTCHA_ACTION_VIDEO, roomId, signal);
              this.progress(project, shot, "video", `submit ${useI2V ? "I2V" : "R2V"}…`);
              checkpoint = useI2V
                ? await flow.submitI2V({ accessToken: sess.accessToken, projectId: roomId, recaptchaToken: token, prompt: prompts.videoPrompt, videoModel, aspect, startImageMediaId: imageMediaId, seed: shot.videoSeed, signal })
                : await flow.submitR2V({ accessToken: sess.accessToken, projectId: roomId, recaptchaToken: token, prompt: prompts.videoPrompt, videoModel, aspect, referenceMediaIds: [imageMediaId], seed: shot.videoSeed, signal });
              checkpoint.transport = "rest";
              Object.assign(shot.video, { pendingMediaName: checkpoint.pendingMediaName, workflowId: checkpoint.workflowId, roomId, seed: checkpoint.seed, mode: useI2V ? "i2v" : "r2v", model: videoModel, transport: "rest" });
            }
            this.store.saveSoon();
          }
          try {
            this.progress(project, shot, "video", "poll…");
            const done = checkpoint.transport === "rpc"
              ? await flowRpc.waitForVideo(this.registry, { projectId: roomId, checkpoint, signal, onTick: (st) => this.progress(project, shot, "video", `poll… ${st || ""}`) })
              : await flow.waitForVideo({ accessToken: sess.accessToken, cookieHeader: sess.cookieHeader, projectId: roomId, checkpoint, signal, onTick: (st) => this.progress(project, shot, "video", `poll… ${st ? st.replace("MEDIA_GENERATION_STATUS_", "").toLowerCase() : ""}`) });
            this.progress(project, shot, "video", "download…");
            const saved = await this.saveMedia(project, "shots", `shot-${String(shot.n).padStart(2, "0")}-${Date.now()}`, done.url, "video", signal);
            return { mediaId: done.mediaId, url: saved.url, file: saved.file, roomId, durationSeconds: saved.durationSeconds, videoGenerationMode: done.videoGenerationMode };
          } catch (error) { error.accepted = true; throw error; }
        } });
        Object.assign(shot.video, video, { status: "done", ms: Date.now() - shot.video.startedAt, stage: "done", thumbUrl: shot.image.url });
        this.log(`ช็อต ${shot.n} · วิดีโอเสร็จ ${Math.round(shot.video.ms / 1000)}s (${model.label}${video.durationSeconds ? ` · ${video.durationSeconds.toFixed(1)}s` : ""})`, "info", { projectId: project.id });
      };

      let lanes = Math.min(par, parVideo);
      if (lanes > 1 && project.shots.some((sh) => String(sh.end || "").trim())) { lanes = 1; this.log("แผนมีตำแหน่ง start/end → เจนทีละช็อต (พร้อมกัน 1) เพื่อแนบเฟรมช็อตก่อนหน้าเป็น reference ให้ต่อเนื่อง", "info", { projectId: project.id }); }
      if (pending.length) this.log(`เจน ${pending.length} ช็อต ทีละช็อต (ภาพ→วิดีโอ) พร้อมกันครั้งละ ${lanes}`, "info", { projectId: project.id });
      for (const sh of pending) if (sh.prepFocus) sh.prep = "รอเจนภาพ · รอคิว…";
      // เจนทีละช็อต: ภาพ → วิดีโอ ของช็อตนั้นให้จบ แล้วค่อยช็อตถัดไป — พร้อมกันได้ครั้งละ `lanes` ช็อต (พร้อมกัน 1 = เรียงลำดับล้วน และแนบเฟรมช็อตก่อนหน้าเป็น reference ได้)
      await this.waves(pending, lanes, (shot) => tagShot(shot, async () => {
        if (signal.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
        shot.status = "image"; shot.error = null; delete shot.prep; delete shot.prepFocus;
        await imageStep(shot);
        this.onProgress?.({ projectId: project.id, shotId: shot.id, kind: "image", stage: "done" });
        if (signal.aborted) throw Object.assign(new Error("หยุดโดยผู้ใช้"), { code: "ABORTED" });
        shot.status = "video"; delete shot.waitVideo;
        await videoStep(shot);
        shot.status = "done";
        this.store.saveSoon(); this.onProgress?.({ projectId: project.id, shotId: shot.id, kind: "video", stage: "done" });
      }));

      // ---- ประกอบ
      await this.assemble(project, signal);
      project.status = "done";
      project.updatedAt = new Date().toISOString();
      this.log(`"${project.title}" เสร็จ ${project.shots.length} ช็อต ใน ${Math.round((Date.now() - startedAt) / 1000)} วิ → ${project.final?.url || "-"}`, "info", { projectId: project.id });
    } catch (error) {
      const aborted = error?.code === "ABORTED" || signal.aborted;
      project.status = aborted ? "stopped" : "failed";
      project.error = aborted ? "หยุดโดยผู้ใช้" : (error?.message || String(error));
      for (const sh of project.shots) {
        for (const kind of ["image", "video"]) { const st = sh[kind]; if (st && st.status === "running") { st.status = aborted ? "stopped" : "failed"; st.stage = aborted ? "หยุด" : "ล้มเหลว"; st.ms = Date.now() - (st.startedAt || Date.now()); } }
        if (!(sh.status === "image" || sh.status === "video")) continue;
        const culprit = !aborted && (!error?.shotId || error.shotId === sh.id);
        sh.status = culprit ? "failed" : "queued"; sh.error = culprit ? project.error : null;
      }
      this.log(aborted ? `หยุด "${project.title}" แล้ว` : `"${project.title}" ล้มเหลว: ${project.error}`, aborted ? "warn" : "error", { projectId: project.id });
    } finally {
      for (const sh of project.shots) { delete sh.prep; delete sh.prepFocus; delete sh.waitVideo; }
      this.store.saveSoon();
      this.onProgress?.({ projectId: project.id, shotId: null, kind: "project", stage: project.status });
    }
  }

  // ประกอบ: ค่าเริ่มต้น "auto" = ffmpeg (worker thread, คงเสียงพูด + เพลงประกอบได้) → ถ้าล้มค่อยใช้ Flow concat
  // options: { method: "auto"|"ffmpeg"|"flow", music: {file, volume}|null, exports: ["9:16"|"16:9"], subtitles: boolean }
  async assemble(project, signal, options = {}) {
    const clips = project.shots.filter((s) => s.video?.file && fs.existsSync(s.video.file));
    if (!clips.length) throw new Error("ไม่มีคลิปให้ประกอบ");
    const settings = this.store.data.settings;
    const method = options.method || settings.assembleMethod || "auto";
    const music = options.music || null;
    const exports = Array.isArray(options.exports) && options.exports.length ? options.exports : [project.aspect || "9:16"];
    project.status = "assembling";
    project.runtime = project.runtime || {};
    project.runtime.assembleStage = `กำลังประกอบ ${clips.length} คลิป (${method})…`;
    this.onProgress?.({ projectId: project.id, shotId: null, kind: "project", stage: "assembling" });
    // ความยาวจริงของคลิป = ที่โมเดลเจน (โมเดล fixedSeconds ให้ 8 วิ แม้แผนวาง 4/6) — ไม่ใช่ shot.sec ของแผน
    const clipSec = (s) => Number(s.video?.seconds) || Number(s.sec) || 8;
    const total = clips.reduce((sum, s) => sum + clipSec(s), 0);
    const stamp = Date.now();
    const srtText = buildSrt(project.shots);
    const srt = srtText ? this.fileFor(project, "final", `final-${stamp}.srt`) : null;
    if (srt) fs.writeFileSync(srt.file, srtText, "utf8");
    const finish = (file, url, extra) => {
      const duration = flow.mp4DurationSeconds(fs.readFileSync(file));
      project.final = { url, file, durationSeconds: duration || total, thumbUrl: clips[0].image?.url || null, srtUrl: srt?.url || null, srtFile: srt?.file || null, clipCount: clips.length, at: new Date().toISOString(), ...extra };
      delete project.runtime.assembleStage;
      return project.final;
    };
    const tryFfmpeg = async () => {
      const outputs = {};
      for (const aspect of exports) {
        const { file, url } = this.fileFor(project, "final", `final-${stamp}${aspect === "16:9" ? "-16x9" : ""}.mp4`);
        project.runtime.assembleStage = `ffmpeg ${aspect}: ${clips.length} คลิป${music ? " + เพลง" : ""}…`;
        this.onProgress?.({ projectId: project.id, shotId: null, kind: "project", stage: "assembling" });
        const r = await this.runFfmpegWorker({ clips: clips.map((c) => ({ file: c.video.file, seconds: clipSec(c) })), output: file, aspect, music: music ? { file: music.file, volume: music.volume ?? settings.musicVolume ?? 0.18 } : null, ffmpegPath: settings.ffmpegPath || "", engine: settings.ffmpegPath && fs.existsSync(settings.ffmpegPath) ? "binary" : "wasm" }, signal, project);
        outputs[aspect] = { file, url, ...r };
      }
      const primary = outputs[exports[0]];
      this.log(`ประกอบด้วย ffmpeg เสร็จ: ${primary.width}x${primary.height} ${Math.round(primary.durationSeconds)} วิ${primary.hasAudio ? " มีเสียง" : " ไม่มีเสียง!"}${primary.music ? " + เพลง" : ""}${primary.silentInputs ? ` (คลิปไม่มีเสียง ${primary.silentInputs} ใส่ silence)` : ""}`, "info", { projectId: project.id });
      return finish(primary.file, primary.url, { method: `ffmpeg-${primary.engine}`, hasAudio: primary.hasAudio, music: music ? path.basename(music.file) : null, exports: Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, v.url])) });
    };
    const tryFlow = async () => {
      if (clips.length === 1) {
        const { file, url } = this.fileFor(project, "final", `final-${stamp}.mp4`);
        fs.copyFileSync(clips[0].video.file, file);
        return finish(file, url, { method: "single", hasAudio: true });
      }
      const s = await this.ensureSession(signal);
      this.log(`ประกอบ ${clips.length} คลิปด้วย Flow concat…`, "info", { projectId: project.id });
      const result = await flow.concatenateVideos({ accessToken: s.accessToken, cookieHeader: s.cookieHeader, clips: clips.map((c) => ({ mediaId: c.video.mediaId, seconds: clipSec(c) })), signal });
      const { file, url } = this.fileFor(project, "final", `final-${stamp}.mp4`);
      if (result.bytes) fs.writeFileSync(file, result.bytes);
      else { const dl = await flow.downloadMedia(result.url, "video", signal); fs.writeFileSync(file, dl.bytes); }
      return finish(file, url, { method: "flow-concat", mediaId: result.mediaId });
    };
    try {
      if (method === "flow") return await tryFlow();
      try { return await tryFfmpeg(); }
      catch (error) {
        if (method === "ffmpeg" || signal.aborted) throw error;
        this.log(`ffmpeg ล้มเหลว (${error.message.slice(0, 160)}) → ใช้ Flow concat แทน`, "warn", { projectId: project.id });
        return await tryFlow();
      }
    } finally { delete project.runtime.assembleStage; }
  }

  runFfmpegWorker(data, signal, project) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(ASSEMBLE_WORKER, { workerData: data });
      const onAbort = () => { worker.terminate(); reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" })); };
      signal?.addEventListener("abort", onAbort, { once: true });
      let lastTick = 0;
      worker.on("message", (m) => {
        if (m.type === "done") { signal?.removeEventListener("abort", onAbort); resolve(m.result); }
        else if (m.type === "error") { signal?.removeEventListener("abort", onAbort); reject(new Error(m.message)); }
        else if (m.type === "log" && Date.now() - lastTick > 3000) { lastTick = Date.now(); const t = /time=(\d{2}:\d{2}:\d{2}\.\d+)/.exec(m.line); if (t && project) { project.runtime.assembleStage = `ffmpeg ${t[1]}`; this.onProgress?.({ projectId: project.id, shotId: null, kind: "project", stage: "assembling" }); } }
      });
      worker.on("error", (e) => { signal?.removeEventListener("abort", onAbort); reject(e); });
      worker.on("exit", (code) => { if (code !== 0) reject(new Error(`ffmpeg worker exited ${code}`)); });
    });
  }
}

function mask(email) { return String(email || "?").replace(/(.{2}).+(@.*)/, "$1…$2"); }

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" }));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("ยกเลิกโดยผู้ใช้"), { code: "ABORTED" })); }, { once: true });
  });
}
