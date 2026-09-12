// ทะเบียน extension ที่ต่อเข้ามาทาง /ws/extension
// - ตรวจ hello: protocol, version อยู่ในช่วง, capabilities ครบ (ขาด/เกิน = ไม่ compatible แต่ยังบอกได้ว่าขาดอะไร)
// - heartbeat: ping ทุก 15 วิ, pong ภายใน 10 วิ, พลาด 3 ครั้งติดถึงตัด และไม่ตัดถ้ามี command ค้างอยู่ (ref1)
// - command(): correlate ด้วย jobId, รองรับ progress (stream), timeout, abort ผ่าน signal
import { EventEmitter } from "node:events";
import { MSG, EXTENSION_VERSION, EXTENSION_VERSION_MIN, EXTENSION_CAPABILITIES, JOB_ID_RE, MAX_FRAME_BYTES, PROTOCOL_VERSION, envelope, versionInRange } from "../shared/protocol.mjs";
import { newId } from "./store.mjs";

const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS = 10_000;
const MAX_MISSED_PONGS = 3;

export class ExtensionRegistry extends EventEmitter {
  constructor({ log }) {
    super();
    this.log = log;
    this.conn = null; // ใช้ตัวเดียว (ตัวล่าสุดที่ hello ผ่านชนะ)
    this.pending = new Map(); // jobId -> { resolve, reject, onProgress, timer }
    this.diagnostics = { reconnects: 0, lastCloseAt: null, lastCloseCode: null };
  }

  status() {
    const c = this.conn;
    if (!c) return { connected: false, version: null, compatible: false, missing: [], unexpected: [], installId: null, reason: "ยังไม่มี Extension เชื่อมต่อ — โหลด unpacked จากโฟลเดอร์ extension/ แล้วกด Reload", ...this.diagnostics };
    return { connected: true, version: c.version, compatible: c.compatible, missing: c.missing, unexpected: c.unexpected, installId: c.installId, profile: c.profile, protocolVersion: c.protocolVersion, reason: c.compatible ? "" : c.reason, expected: EXTENSION_VERSION, minimum: EXTENSION_VERSION_MIN, inFlight: this.pending.size, ...this.diagnostics };
  }

  attach(ws, origin) {
    const conn = { ws, origin, installId: null, version: null, compatible: false, missed: 0, pongTimer: null, pingTimer: null, helloAt: null };
    ws.on("message", (raw) => this.onFrame(conn, raw));
    ws.on("close", () => this.onClose(conn));
    ws.on("pong", () => { /* ws-level pong ไม่ใช้ */ });
    conn.pingTimer = setInterval(() => this.heartbeat(conn), PING_INTERVAL_MS);
    conn.pingTimer.unref?.();
  }

  heartbeat(conn) {
    if (conn.ws.closed) return;
    this.send(conn, MSG.EXT_PING, { at: Date.now() });
    clearTimeout(conn.pongTimer);
    conn.pongTimer = setTimeout(() => {
      conn.missed += 1;
      // ห้ามตัด socket ที่มี command ค้าง — งานยาว (Gemini stream) ไม่ควรตายเพราะ heartbeat
      if (conn.missed >= MAX_MISSED_PONGS && this.pending.size === 0) {
        this.log(`Extension ไม่ตอบ pong ${conn.missed} ครั้งติด — ตัดการเชื่อมต่อ`, "warn");
        conn.ws.close(4000, "heartbeat");
      }
    }, PONG_TIMEOUT_MS);
    conn.pongTimer.unref?.();
  }

  send(conn, type, data, id = "") {
    try { conn.ws.send(JSON.stringify(envelope(type, data, id))); } catch { /* ปิดแล้ว */ }
  }

  onFrame(conn, raw) {
    if (typeof raw !== "string" || raw.length > MAX_FRAME_BYTES) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const data = msg?.data || {};
    switch (msg?.type) {
      case MSG.EXT_HELLO: return this.onHello(conn, data);
      case MSG.EXT_PONG: conn.missed = 0; clearTimeout(conn.pongTimer); return;
      case MSG.EXT_PROGRESS: { const p = this.pending.get(String(data.jobId)); p?.onProgress?.(data); return; }
      case MSG.EXT_RESULT: { const p = this.take(String(data.jobId)); p?.resolve(data.result); return; }
      case MSG.EXT_ERROR: { const p = this.take(String(data.jobId)); if (p) { const e = new Error(data.error || "extension error"); e.code = data.code || "EXT_ERROR"; p.reject(e); } return; }
      case MSG.EXT_STATUS: this.emit("status", data); return;
      case MSG.EXT_CAPTURE: this.emit("capture", data); return;
      default: return;
    }
  }

  onHello(conn, data) {
    conn.installId = String(data.installId || "");
    conn.version = String(data.version || "");
    conn.profile = String(data.profile || "");
    conn.protocolVersion = Number(data.protocolVersion);
    const caps = Array.isArray(data.capabilities) ? data.capabilities.map(String) : [];
    conn.missing = EXTENSION_CAPABILITIES.filter((c) => !caps.includes(c));
    conn.unexpected = caps.filter((c) => !EXTENSION_CAPABILITIES.includes(c));
    const versionOk = versionInRange(conn.version);
    conn.compatible = versionOk && conn.protocolVersion === PROTOCOL_VERSION && conn.missing.length === 0 && /^[A-Za-z0-9-]{16,128}$/.test(conn.installId);
    conn.reason = !versionOk ? `version ${conn.version} อยู่นอกช่วง ${EXTENSION_VERSION_MIN}–${EXTENSION_VERSION}` : conn.protocolVersion !== PROTOCOL_VERSION ? `protocol ${conn.protocolVersion} ≠ ${PROTOCOL_VERSION}` : conn.missing.length ? `ขาด capability: ${conn.missing.join(", ")}` : "";
    conn.helloAt = Date.now();
    if (this.conn && this.conn !== conn) { this.diagnostics.reconnects += 1; try { this.conn.ws.close(4001, "replaced"); } catch { /* ignore */ } }
    this.conn = conn;
    this.log(conn.compatible ? `Extension v${conn.version} เชื่อมต่อแล้ว (${caps.length} capabilities)` : `Extension v${conn.version} เชื่อมต่อแต่ไม่ compatible: ${conn.reason}`, conn.compatible ? "info" : "warn");
    this.emit("change");
  }

  onClose(conn) {
    clearInterval(conn.pingTimer);
    clearTimeout(conn.pongTimer);
    if (this.conn === conn) {
      this.conn = null;
      this.diagnostics.lastCloseAt = new Date().toISOString();
      this.log("Extension หลุดการเชื่อมต่อ", "warn");
      for (const [jobId, p] of this.pending) { this.take(jobId); const e = new Error("Extension หลุดระหว่างทำงาน"); e.code = "EXT_DISCONNECTED"; p.reject(e); }
      this.emit("change");
    }
  }

  take(jobId) {
    const p = this.pending.get(jobId);
    if (!p) return null;
    clearTimeout(p.timer);
    this.pending.delete(jobId);
    return p;
  }

  // สั่ง extension แล้วรอผล; onProgress ถูกเรียกทุกครั้งที่มี ext.progress; signal ยกเลิกได้
  command(action, data = {}, { timeoutMs = 60_000, onProgress = null, signal = null } = {}) {
    const conn = this.conn;
    if (!conn || !conn.compatible) {
      const e = new Error(conn ? `Extension ไม่ compatible: ${conn.reason}` : "Extension ยังไม่เชื่อมต่อ");
      e.code = "EXT_UNAVAILABLE";
      return Promise.reject(e);
    }
    const jobId = newId("job");
    if (!JOB_ID_RE.test(jobId)) throw new Error("jobId ไม่ถูกต้อง");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.take(jobId); const e = new Error(`${action} หมดเวลา (${Math.round(timeoutMs / 1000)} วิ)`); e.code = "EXT_TIMEOUT"; reject(e); }, timeoutMs);
      timer.unref?.();
      this.pending.set(jobId, { resolve, reject, onProgress, timer, action });
      signal?.addEventListener("abort", () => {
        if (!this.pending.has(jobId)) return;
        this.take(jobId);
        const e = new Error("ยกเลิกโดยผู้ใช้"); e.code = "ABORTED"; reject(e);
      }, { once: true });
      this.send(conn, MSG.COMMAND, { jobId, action, ...data }, jobId);
    });
  }
}
