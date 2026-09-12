// เทสต์ registry ด้วย socket ปลอม (ไม่ต้องเปิดพอร์ต): hello ผ่าน/ไม่ผ่าน, command + progress + error, timeout, disconnect
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { ExtensionRegistry } from "../server/extension-registry.mjs";
import { MSG, EXTENSION_VERSION, EXTENSION_CAPABILITIES, envelope } from "../shared/protocol.mjs";

class FakeWs extends EventEmitter {
  constructor() { super(); this.sent = []; this.closed = false; }
  send(text) { this.sent.push(JSON.parse(text)); }
  close(code) { this.closed = true; this.emit("close", code); }
  receive(type, data, id = "") { this.emit("message", JSON.stringify(envelope(type, data, id))); }
}

function connected(version = EXTENSION_VERSION, capabilities = EXTENSION_CAPABILITIES) {
  const reg = new ExtensionRegistry({ log: () => {} });
  const ws = new FakeWs();
  reg.attach(ws, "");
  ws.receive(MSG.EXT_HELLO, { installId: "0123456789abcdef0123", version, protocolVersion: 1, capabilities });
  return { reg, ws };
}

test("hello ที่ version อยู่ในช่วงและ capability ครบ = compatible", () => {
  const { reg } = connected();
  assert.equal(reg.status().connected, true);
  assert.equal(reg.status().compatible, true);
});

test("version นอกช่วง หรือ capability ขาด = ไม่ compatible พร้อมเหตุผล", () => {
  assert.equal(connected("99.0.0").reg.status().compatible, false);
  const missing = connected(EXTENSION_VERSION, EXTENSION_CAPABILITIES.slice(0, 3));
  assert.equal(missing.reg.status().compatible, false);
  assert.ok(missing.reg.status().missing.includes("gemini.generate"));
  await_rejects(missing.reg.command("ping"), "EXT_UNAVAILABLE");
});

test("command ได้ progress หลายครั้งแล้ว resolve ด้วย result", async () => {
  const { reg, ws } = connected();
  const progress = [];
  const promise = reg.command("gemini.generate", { prompt: "x" }, { onProgress: (p) => progress.push(p.text) });
  const cmd = ws.sent.find((m) => m.type === MSG.COMMAND);
  assert.equal(cmd.data.action, "gemini.generate");
  ws.receive(MSG.EXT_PROGRESS, { jobId: cmd.data.jobId, text: "ab" });
  ws.receive(MSG.EXT_PROGRESS, { jobId: cmd.data.jobId, text: "abcd" });
  ws.receive(MSG.EXT_RESULT, { jobId: cmd.data.jobId, result: { text: "abcdef", cid: "c1" } });
  const result = await promise;
  assert.deepEqual(progress, ["ab", "abcd"]);
  assert.equal(result.cid, "c1");
  assert.equal(reg.pending.size, 0);
});

test("ext.error กลายเป็น reject พร้อม code", async () => {
  const { reg, ws } = connected();
  const promise = reg.command("gemini.status");
  const cmd = ws.sent.find((m) => m.type === MSG.COMMAND);
  ws.receive(MSG.EXT_ERROR, { jobId: cmd.data.jobId, error: "ไม่มีแท็บ", code: "GEMINI_SIGNED_OUT" });
  await assert.rejects(promise, (e) => e.code === "GEMINI_SIGNED_OUT");
});

test("timeout และ disconnect ทำให้ command ค้างถูก reject", async () => {
  const { reg, ws } = connected();
  await assert.rejects(reg.command("ping", {}, { timeoutMs: 20 }), (e) => e.code === "EXT_TIMEOUT");
  const promise = reg.command("ping", {}, { timeoutMs: 5000 });
  ws.close(1000);
  await assert.rejects(promise, (e) => e.code === "EXT_DISCONNECTED");
  assert.equal(reg.status().connected, false);
});

function await_rejects(promise, code) { promise.catch((e) => assert.equal(e.code, code)); }
