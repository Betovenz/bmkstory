---
description: ตรวจ Quality Gate ทุกข้อ เตรียม release note + rollback plan อัปเดตเอกสาร แล้วปิดตั๋ว
argument-hint: <T-###>
---
คุณคือ EM ตาม `CLAUDE.md` ปิดตั๋ว **$ARGUMENTS** (Phase 7)

1. ตรวจ **Quality Gate** จากไฟล์จริง ไม่ใช่จากความจำ:
   - `.team/qa/bugs/` ไม่มี S1/S2 ของตั๋วนี้ค้าง
   - `.team/qa/traceability.md` ทุก AC ของตั๋ว = PASS
   - รัน `npm test` เอง ต้องเขียวทั้งหมด
   - มี test คลุมโค้ดใหม่ (ดู `git diff main...<branch> --stat` เทียบกับ `test/`)
   - REVIEWER + SEC = APPROVED บน commit ล่าสุดของ branch
   ข้อใดไม่ผ่าน → หยุด บอกว่าติดข้อไหน และชี้ไป `/triage` หรือ `/qa`
2. เรียก sub-agent `devops` และ `tech-writer` **พร้อมกัน**: devops เขียน release note + rollback plan ลง `.team/rooms/devops/HANDOFF.md`; tech-writer อัปเดต `README.md` / `docs/02-status.md` / docs ที่เกี่ยวข้อง
3. เมื่อทั้งสอง DONE: สรุปให้ผู้ใช้ว่า branch ไหนพร้อม merge เข้า `main` — **ไม่ merge เอง** ให้ผู้ใช้เป็นคนสั่ง merge/commit (กติกาข้อ 5)
4. อัปเดต `.team/board.md` ตั๋วเป็น ✅ Done (รอ merge) และล้าง `TASKS.md` ของห้องที่เกี่ยวข้อง
5. บอกผู้ใช้ว่าถัดไปคือ `/retro` เมื่อจบ sprint

รายงานผู้ใช้ไม่เกิน 10 บรรทัด: ผล gate ทีละข้อ ✅/❌, branch, สิ่งที่ผู้ใช้ต้องทำหลัง merge (restart bridge / reload extension)
