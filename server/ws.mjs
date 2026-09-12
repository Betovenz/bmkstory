// WebSocket server ขั้นต่ำ (RFC 6455) — ไม่ใช้ dependency ภายนอก
// รองรับ text frame, ping/pong, close; ไม่รองรับ extension/compression (ไม่ต้องใช้ในเครื่องเดียว)
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_FRAME = 4 * 1024 * 1024;

export class WsSocket extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.closed = false;
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("close", () => this.finish());
    socket.on("error", () => this.finish());
    socket.setNoDelay(true);
  }

  finish() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close");
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      if (this.buffer.length < 2) return;
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (length > MAX_FRAME) { this.close(1009, "frame too large"); return; }
      const maskLength = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLength + length) return;
      let payload = this.buffer.subarray(offset + maskLength, offset + maskLength + length);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const out = Buffer.allocUnsafe(length);
        for (let i = 0; i < length; i += 1) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      }
      this.buffer = this.buffer.subarray(offset + maskLength + length);
      this.handleFrame(fin, opcode, payload);
    }
  }

  handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) { this.close(1000); return; }
    if (opcode === 0x9) { this.sendFrame(0xA, payload); return; }
    if (opcode === 0xA) { this.emit("pong"); return; }
    if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
      this.fragments.push(payload);
      if (!fin) return;
      const whole = Buffer.concat(this.fragments);
      this.fragments = [];
      if (opcode === 0x2) { this.emit("binary", whole); return; }
      this.emit("message", whole.toString("utf8"));
    }
  }

  sendFrame(opcode, payload) {
    if (this.closed || this.socket.destroyed) return false;
    const length = payload.length;
    let header;
    if (length < 126) {
      header = Buffer.from([0x80 | opcode, length]);
    } else if (length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(length), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
    return true;
  }

  send(text) {
    return this.sendFrame(0x1, Buffer.from(String(text), "utf8"));
  }

  ping() {
    return this.sendFrame(0x9, Buffer.alloc(0));
  }

  close(code = 1000, reason = "") {
    if (this.closed) return;
    try {
      const body = Buffer.alloc(2 + Buffer.byteLength(reason));
      body.writeUInt16BE(code, 0);
      body.write(reason, 2);
      this.sendFrame(0x8, body);
    } catch { /* socket อาจปิดไปแล้ว */ }
    this.finish();
    this.socket.end();
  }
}

// ใช้กับ server.on("upgrade")
export function acceptUpgrade(request, socket, head) {
  const key = request.headers["sec-websocket-key"];
  if (!key || String(request.headers.upgrade || "").toLowerCase() !== "websocket") {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return null;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write([
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
    "\r\n",
  ].join("\r\n"));
  const ws = new WsSocket(socket);
  if (head && head.length) ws.onData(head);
  return ws;
}
