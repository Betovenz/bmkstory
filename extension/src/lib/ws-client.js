// หา bridge บน 127.0.0.1 ในช่วงพอร์ต แล้วต่อ WebSocket แบบ reconnect เอง
import { DEFAULT_PORT, PORT_SCAN_SPAN, compatibleHealth } from "./protocol.js";

export async function discoverBridge(ownVersion, preferredPort = null) {
  const ports = [];
  if (preferredPort) ports.push(preferredPort);
  for (let p = DEFAULT_PORT; p <= DEFAULT_PORT + PORT_SCAN_SPAN; p += 1) if (p !== preferredPort) ports.push(p);
  for (const port of ports) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { credentials: "omit", signal: AbortSignal.timeout(1500) });
      if (!res.ok) continue;
      const payload = await res.json();
      if (compatibleHealth(payload, ownVersion)) return { port, payload };
      // bridge ของเราแต่ version ไม่ตรง — รายงานให้ popup เห็นแทนที่จะเงียบ
      if (payload?.service === "bmkode-story") return { port, payload, incompatible: true };
    } catch { /* พอร์ตนี้ไม่ใช่ */ }
  }
  return null;
}

export class ReconnectingWS {
  constructor({ url, onOpen, onMessage, onClose }) {
    this.url = url;
    this.onOpen = onOpen;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.ws = null;
    this.closedByUs = false;
  }

  connect() {
    this.closedByUs = false;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => this.onOpen?.(this);
    ws.onmessage = (event) => this.onMessage?.(event.data);
    ws.onclose = (event) => { if (this.ws === ws) this.ws = null; this.onClose?.(event.code, this.closedByUs); };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }

  get open() { return !!this.ws && this.ws.readyState === WebSocket.OPEN; }

  close() {
    this.closedByUs = true;
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
  }
}
