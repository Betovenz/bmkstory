# Test Strategy — BMKODE STORY

## เครื่องมือที่มี
- `npm test` → `node --test test/*.test.mjs` (Node ≥ 20, ไม่มี dependency)
- `server/fake-extension.mjs` แทน extension/Gemini/Flow จริง — suite อัตโนมัติ **ห้าม** ยิง provider จริง
- preview "bridge" (`.claude/launch.json`) + `http://127.0.0.1:26262/?mock=1` (`&gemini=limited|offline`, `&credits=2`) สำหรับ E2E/exploratory บนหน้าจอ
- ไม่มี linter / type check → L1 = `node --check` ทุกไฟล์ `.mjs`/`.js` ที่แตะ

## ชั้นที่ใช้กับโปรเจกต์นี้
| ชั้น | ทำอย่างไร | บังคับในโหมด |
|---|---|---|
| L1 Static | `node --check` | QUICK, STANDARD, FULL |
| L2 Unit | `node:test` ใน `test/` logic ใน `shared/`, `server/store.mjs`, `server/runner.mjs`, `server/assemble.mjs` | QUICK, STANDARD, FULL |
| L3 Integration | bridge จริง + fake-extension ผ่าน WS/HTTP (`test/flow-rpc.test.mjs` เป็นตัวอย่าง) | STANDARD, FULL |
| L4 Contract | payload จริงเทียบ `shared/protocol.mjs` และ contract ใน `rooms/architecture/HANDOFF.md` | STANDARD, FULL |
| L5 E2E | journey บนหน้าจอ: Brief → โปรเจกต์ → ห้องแชท → แผน → ตาราง Shot → คิว → ผลงาน (mock) | STANDARD, FULL |
| L6 Regression | `npm test` ทั้งหมดเขียว | ทุกโหมด |
| L7 Performance | เฉพาะเมื่อ AC ระบุ (เช่น เวลาประกอบ ffmpeg, เวลาต่อ extension) | FULL หรือเมื่อ AC ระบุ |
| L8 Security | `security-reviewer` | STANDARD, FULL |
| L9 Exploratory | provider offline/limited, กด Stop กลางทาง, เน็ตหลุด, input ยาว/ว่าง/emoji, ยิงซ้ำ, เปิด bridge ซ้อน | STANDARD, FULL |
| L10 UAT | เทียบ AC ทีละข้อบนหน้าจอ mock หรือ bridge จริง | ทุกโหมด |

## กติกา
- test ใช้ temp dir (`fs.mkdtempSync`) ห้ามแตะ `data/` ของผู้ใช้
- ผลทุกครั้งลง `reports/RUN-<YYYY-MM-DD>.md` และ `traceability.md`
- บั๊กทุกตัวเป็นไฟล์ใน `bugs/` — ไม่มีไฟล์ = ไม่มีบั๊ก
