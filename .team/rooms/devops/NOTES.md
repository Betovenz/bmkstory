# NOTES — devops

บันทึกระหว่างทำ: สมมติฐาน, ทางที่ลองแล้วไม่เวิร์ก, สิ่งที่ค้นพบเกี่ยวกับโค้ด (ใหม่สุดอยู่บน)

## 2026-09-19 — สถานะ git ก่อนเริ่ม T-001 (EM)
- `main` มีงานค้างไม่ได้ commit: 17 ไฟล์แก้ (+1495/−622) + ไฟล์ใหม่ `extension/src/content/flow.js`, `server/flow-rpc.mjs`, test 3 ไฟล์ + `.claude/agents|commands`, `.team/`, `CLAUDE.md`
- ต้องตัดสินใจก่อน `/assign`: commit งานค้างเป็น baseline (แนะนำ) หรือแยก branch — ไม่งั้น branch ของทุกตั๋วจะพาการเปลี่ยนแปลงเหล่านี้ไปด้วยและ review จะปนกัน
- git เตือน LF→CRLF หลายไฟล์ → ควรมี `.gitattributes` (`* text=auto eol=lf`) ตั๋วเล็กให้ DEVOPS
