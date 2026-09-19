# CHARTER — backend (BE)

ผู้ทำ: sub-agent `backend-dev`

## ขอบเขต (เป็นเจ้าของ)
- `server/` (bridge, store, runner, flow-client, assemble, ws, registry)
- `shared/` (protocol, catalog)
- `extension/` (MV3 background/content/popup)

## มาตรฐาน
- test คู่โค้ดใน `test/*.test.mjs` ด้วย `node:test` + `server/fake-extension.mjs`
- `npm test` และ `node --check` ผ่านก่อนรายงาน
- แก้ `extension/` → bump version ใน `extension/manifest.json` และ `shared/protocol.mjs`
- ห้าม log cookie/token; test ใช้ temp dir ไม่แตะ `data/`

## ห้ามแตะ
- แตะ `web/`
- แก้ `scripts/`, `*.bat`, `package.json`
- เพิ่ม dependency
- commit เข้า main
- ไฟล์ของห้องอื่น — ต้องเปิด HANDOFF/BLOCKER แทน (กติกาข้อ 2)
