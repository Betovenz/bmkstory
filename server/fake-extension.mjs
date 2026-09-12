// ตัวปลอมของ extension สำหรับเทสต์ bridge + UI โดยไม่ต้องเปิด Chrome
// พูดโปรโตคอล /ws/extension เหมือนของจริง แต่ตอบ Gemini ด้วยข้อความจำลอง (stream) + แผน JSON
//   node server/fake-extension.mjs [--port 26262] [--limited] [--offline-gemini] [--version 0.0.1]
import { MSG, ACTION, EXTENSION_CAPABILITIES, EXTENSION_VERSION, DEFAULT_PORT, envelope } from "../shared/protocol.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf(name); return i === -1 ? fallback : (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true); };
const port = Number(opt("--port", process.env.PORT || DEFAULT_PORT));
const version = String(opt("--version", EXTENSION_VERSION));
const limited = !!opt("--limited", false);
const offlineGemini = !!opt("--offline-gemini", false);
const installId = "fake-" + "0123456789abcdef".repeat(2);

const PLAN = {
  logline: "แมวส้มอยากเป็นนักบินอวกาศ จึงสร้างจรวดจากกล่องกระดาษ", kind: "viral",
  characters: [{ name: "แมวส้ม", look: "แมวส้มอ้วน ตาโต ใส่หมวกนักบิน", voice: "เสียงหญิง 01" }],
  structure: [{ label: "Hook", shots: [1] }, { label: "Build", shots: [2, 3] }, { label: "Payoff", shots: [4] }],
  shots: [
    { n: 1, sec: 8, visual: "แมวส้มนั่งมองดวงจันทร์ผ่านหน้าต่างตอนกลางคืน", motion: "กล้องดอลลี่เข้าหาหน้าแมวช้า ๆ", dialogue: "ถ้าแมวไปดวงจันทร์ได้ จะเป็นยังไงนะ", characters: ["แมวส้ม"], scene: "" },
    { n: 2, sec: 8, visual: "แมวส้มต่อกล่องกระดาษเป็นจรวดกลางห้องนั่งเล่น", motion: "ไทม์แลปส์มุมสูง", dialogue: "สร้างเอง ไม่ต้องรอใคร", characters: ["แมวส้ม"], scene: "ซีน A" },
    { n: 3, sec: 8, visual: "จรวดกล่องกระดาษพุ่งขึ้นจากสวนหลังบ้าน ควันฟุ้ง", motion: "กล้องแพนตามขึ้นฟ้า", dialogue: "สาม สอง หนึ่ง ไปเลย!", characters: ["แมวส้ม"], scene: "ซีน A" },
    { n: 4, sec: 8, visual: "แมวส้มลอยอยู่บนดวงจันทร์ มองโลกสีฟ้าไกล ๆ", motion: "เครนอัพเผยโลกทั้งใบ", dialogue: "", characters: ["แมวส้ม"], scene: "" },
  ],
};

const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/extension`);
const send = (type, data, id = "") => ws.send(JSON.stringify(envelope(type, data, id)));
let counter = 0;

ws.addEventListener("open", () => {
  console.log(`[fake-ext] connected → ${port}, version ${version}`);
  send(MSG.EXT_HELLO, { installId, version, protocolVersion: 1, capabilities: EXTENSION_CAPABILITIES, profile: "fake@example.com" });
});
ws.addEventListener("close", (e) => { console.log("[fake-ext] closed", e.code); process.exit(0); });
ws.addEventListener("message", async (event) => {
  const msg = JSON.parse(event.data);
  if (msg.type === MSG.EXT_PING) { send(MSG.EXT_PONG, { at: Date.now() }); return; }
  if (msg.type !== MSG.COMMAND) return;
  const { jobId, action } = msg.data;
  console.log(`[fake-ext] ${action}`);
  const result = (r) => send(MSG.EXT_RESULT, { jobId, result: r }, jobId);
  const error = (message, code = "") => send(MSG.EXT_ERROR, { jobId, error: message, code }, jobId);
  const gemini = offlineGemini ? { tabReady: false, signedIn: false, limited: false, reason: "ไม่มีแท็บ (fake)" } : { tabReady: true, signedIn: true, limited, limitResetAt: limited ? new Date(Date.now() + 3600_000).toISOString() : null };
  switch (action) {
    case ACTION.PING: return result({ pong: Date.now(), version });
    case ACTION.STATUS: return result({ gemini, flow: { tabOpen: false, hasSessionCookie: false } });
    case ACTION.GEMINI_STATUS: return result(gemini);
    case ACTION.GEMINI_ENSURE_TAB: return result({ tabId: 1 });
    case ACTION.FLOW_STATUS: return result({ tabOpen: false, hasSessionCookie: false });
    case ACTION.FLOW_ENSURE_TAB: return result({ tabId: 2 });
    case ACTION.GEMINI_UPLOAD: return result({ fileId: `/contrib_service/ttl_1d/fake_${Date.now()}`, name: msg.data.name, mime: msg.data.mime, bytes: 1234 });
    case ACTION.GEMINI_ABORT: return result({ aborted: true });
    case ACTION.GEMINI_GENERATE: {
      if (offlineGemini) return error("ไม่มีแท็บ Gemini (fake)", "GEMINI_SIGNED_OUT");
      counter += 1;
      const cid = msg.data.cid || `c_fake${counter}`; const rid = `r_fake${Date.now()}`; const rcid = `rc_fake${Date.now()}`;
      const wantsJson = /json|แผน|วางแผน|schema/i.test(msg.data.prompt || "");
      const full = wantsJson
        ? `นี่คือแผนเรื่อง ${PLAN.shots.length} ช็อต ช็อตละ 8 วิ (คำตอบจำลองจาก fake-extension)\n\n\`\`\`json\n${JSON.stringify(PLAN, null, 2)}\n\`\`\``
        : `รับทราบครับ (fake-extension) คุณพิมพ์ว่า: "${msg.data.prompt}"\n\n- ข้อ 1\n- ข้อ 2\n\n**ลองพิมพ์คำว่า "วางแผน" เพื่อรับ JSON แผนเรื่อง**`;
      for (let i = 60; i < full.length; i += 60) { send(MSG.EXT_PROGRESS, { jobId, text: full.slice(0, i), cid, rid, rcid }); await new Promise((r) => setTimeout(r, 40)); }
      return result({ text: full, cid, rid, rcid });
    }
    default: return error(`ไม่รองรับ ${action}`);
  }
});
