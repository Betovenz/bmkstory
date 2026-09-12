# BMKODE STORY

สร้างคลิปไวรัล TikTok (16–60 วิ) และเรื่องราวยาว (ละคร / หนัง / อนิเมชั่น) สำหรับ YouTube
จากคลิป Google Flow ฉากละ ~8 วิ โดยให้ Gemini เป็นคนวางแผนเรื่อง — ติดต่อทั้งสองผ่าน Chrome extension ตัวเดียว

## เริ่มใช้งาน

```bash
npm start
```

หรือดับเบิลคลิก `start-bmkode.bat` แล้วเปิด `http://127.0.0.1:26262` (ถ้าพอร์ตชนจะเลื่อนขึ้นเองถึง 26282)

**เปิดเป็นหน้าต่างแอป** (ไม่มีแถบ URL/แท็บ): ดับเบิลคลิก `electron.bat` — เปิด bridge ให้เบื้องหลัง (หรือใช้ตัวที่รันอยู่แล้ว) แล้วเปิด Chrome/Edge โหมด `--app` ในโปรไฟล์แยก; ปิดหน้าต่าง = ปิด bridge ที่มันเปิดเอง
Extension + แท็บ Gemini/Flow ยังอยู่ใน Chrome ปกติของคุณเหมือนเดิม
ต้องมี Node.js 20 ขึ้นไป **ไม่มี dependency ภายนอก**

ดูหน้าจอโดยไม่ต่อ bridge: `http://127.0.0.1:26262/?mock=1` (เพิ่ม `&gemini=limited|offline` หรือ `&credits=2` เพื่อดูสถานะอื่น)

## สถานะตอนนี้

| ส่วน | สถานะ |
|---|---|
| Web UI 10 หน้า ตามต้นแบบ v2 | ✅ ครบ — Dashboard / สร้างเรื่อง / คุยกับ AI / โปรเจกต์ (วางแผน + ตาราง Shot) / ตัวละคร / คิว / ผลงาน / ตั้งค่า / โพสต์·ประวัติ (empty state) |
| bridge (HTTP + WebSocket + JSON store) | ✅ `server/server.mjs` — โปรเจกต์ ห้องแชท ตาราง shot ตัวละคร ตั้งค่า เขียนลง `data/` จริง |
| Brief → โปรเจกต์ → ห้องแชท → prompt แรกจาก Brief | ✅ ทดสอบ end-to-end แล้ว |
| ตาราง Shot: แก้ inline / เปลี่ยนวิ / เพิ่ม-ลบ-เลื่อน / ตัวนับคำ / ประเมินเครดิต / บล็อกส่งคิว | ✅ |
| ตรวจ JSON แผนเรื่องจากคำตอบ Gemini → การ์ด "สร้างเรื่องจากแผนนี้" / "ใช้แผนนี้" | ✅ (`shared/catalog.mjs` `parsePlanFromText`) |
| Extension MV3 (`extension/`) — port scan, hello + version range, heartbeat, popup | ✅ milestone 1 |
| Gemini in-page client — StreamGenerate stream, ห้องใหม่/ต่อห้อง (`cid/rid/rcid`), แนบรูป (upload), หยุด, สถานะ/ขีดจำกัด | ✅ milestone 2 — **ผ่านกับ Gemini จริงแล้ว** (ติดตั้ง: `docs/03-extension-setup.md`) |
| fake-extension + unit test registry (`npm test`) | ✅ ทั้งเส้น UI→bridge→extension ผ่านด้วยตัวปลอม |
| Flow จริง: cookie + reCAPTCHA จาก extension · `server/flow-client.mjs` · runner (ตัวละครก่อน → ภาพ → วิดีโอ, checkpoint, Stop ทันที) | ✅ เจนจริงผ่านแล้ว (Veo Lite ฟรี) |
| ประกอบ: ffmpeg ในตัว (wasm, worker) + เสียง + เพลงประกอบ + .srt + 16:9 · อัตโนมัติหลังเจน + ปุ่มประกอบเอง · Flow concat สำรอง | ✅ ดู `docs/04-complete-version.md` |
| โพสต์ TikTok / YouTube, ซับ burn-in, Film mode | ⏳ เฟส 3 (รายการใน `docs/04-complete-version.md` §C) |

## โครงสร้าง

```
extension/  manifest.json · src/background.js (bridge link, tabs) · src/content/gemini.js (StreamGenerate/upload ในแท็บจริง) · src/popup/
shared/     protocol.mjs (message types, port, version range) · catalog.mjs (โมเดล เครดิต สไตล์ เสียง prompt builder plan schema) — import ได้ทั้ง Node และ browser
server/     server.mjs · extension-registry.mjs · flow-client.mjs · runner.mjs · assemble.mjs (+worker) · ws.mjs · store.mjs · seed/
tools/      media-core/ (ffmpeg.wasm — คัดลอกจาก AutoGT Pro/lib/media-core ถ้าไฟล์ .wasm หาย)
web/        index.html · styles.css (token จากต้นแบบ) · app.js (SPA) · mock-state.js (?mock=1)
docs/       00-blueprint.md (สถาปัตยกรรม + สิ่งที่อ่านได้จาก HAR) · 01-ui-plan.md (สเปก UI)
data/       bmkode.json (โปรเจกต์ ตัวละคร ตั้งค่า + สถานะหน้าจอล่าสุด) · chats/<id>.json · activity.json (ประวัติการกระทำ) — สร้างเอง ไม่ commit
```

## เมื่อแก้โค้ดต้องทำอะไร

| แก้ที่ไหน | ต้องทำ |
|---|---|
| `server/` `shared/` | Ctrl+C แล้ว `npm start` ใหม่ |
| `web/` | refresh หน้าเว็บ |
| `extension/` | Reload ที่ chrome://extensions + bump version ใน `manifest.json` และ `shared/protocol.mjs` |

## กติกาที่ยึด (จาก ref1/ref2 ที่วัดจริงมาแล้ว)

เห็นเครดิตก่อนเสีย · แก้ก่อนเจน · สถานะจริงตลอดเวลา (ไม่แกล้งตอบเมื่อ provider ไม่พร้อม) · หยุดได้ทันที · ไทยเป็นหลัก
รายละเอียดใน `docs/00-blueprint.md` §3
