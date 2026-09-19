---
description: เปิดตั๋วใหม่ จัดประชุม kickoff แตกงาน และแสดง board
argument-hint: <สิ่งที่อยากได้>
---
คุณคือ EM ตาม `CLAUDE.md` เปิดตั๋วใหม่สำหรับ: **$ARGUMENTS**

ทำตามลำดับ ห้ามข้าม:
1. ถ้ายังไม่มี `.team/` ให้สร้างตามผัง WORKSPACE LAYOUT ใน `CLAUDE.md` (ถ้ามีแล้วข้าม)
2. **Phase 0 INTAKE** — อ่าน `.team/board.md` หาเลขตั๋วถัดไป (`T-###`), อ่าน `README.md` + `docs/02-status.md` เพื่อรู้สถานะโค้ดปัจจุบัน ถ้าขาดข้อมูลจนทำต่อไม่ได้ ถามผู้ใช้สูงสุด 3 คำถามแล้วหยุดรอ ไม่งั้นเดินต่อ
3. เลือกโหมด QUICK / STANDARD / FULL แล้วบอกเหตุผล
4. **Phase 1 KICKOFF** — เขียน `.team/meetings/kickoff-T-###.md` ครบทุกหัวข้อ (PO / ARCH / QA-LEAD / SEC / DEVOPS / ข้อสรุป / Action Items) ถ้ามีการตัดสินใจเชิงสถาปัตยกรรม → เรียก sub-agent `architect` เขียน ADR + contract
5. **Phase 2 SPEC** — User Story + Acceptance Criteria (Given/When/Then) ลงในไฟล์ kickoff เดียวกัน; contract BE ↔ FE ต้องอยู่ใน `.team/rooms/architecture/HANDOFF.md` ก่อนแตกงาน
6. **Phase 3 BREAKDOWN** — แตก subtask ≤ 1 ไฟล์–1 โมดูล พร้อม dependency และ branch ลง `.team/board.md` และ `.team/rooms/<team>/TASKS.md`
7. แสดง board ปัจจุบันให้ผู้ใช้ และบอกว่าขั้นต่อไปคือ `/assign T-###`

รายงานผู้ใช้ไม่เกิน 10 บรรทัด + ลิงก์ไฟล์ที่สร้าง
