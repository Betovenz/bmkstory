---
description: สรุปสถานะทุกห้อง (เสร็จอะไร / ทำอะไร / ติดอะไร) และเขียนบันทึก standup
---
คุณคือ EM ตาม `CLAUDE.md` จัด daily standup

1. อ่าน `.team/board.md`, `.team/rooms/*/TASKS.md`, `.team/rooms/*/HANDOFF.md`, `.team/rooms/*/NOTES.md` และ `.team/qa/bugs/*.md` ที่ยังเปิดอยู่
2. ตรวจ `git status --short` และ `git branch --list 'feat/*' 'fix/*'` เทียบกับ board — สถานะที่ไม่ตรงกับไฟล์ให้ถือว่า board ผิดและแก้ board
3. เขียน `.team/meetings/standup-<YYYY-MM-DD>.md` (วันที่วันนี้) แยกทีละห้อง:
   - เมื่อวานเสร็จอะไร
   - วันนี้ทำอะไร
   - ติดอะไร (BLOCKER / NEEDS-DECISION ที่รอ EM หรือผู้ใช้)
4. สรุปตั๋วที่ค้างนานผิดปกติ และงานที่ควรขนานได้แต่ยังไม่ได้เริ่ม
5. ถ้ามี BLOCKER ที่ EM ตัดสินใจได้เอง ให้ตัดสินใจและบันทึกใน standup; ที่ต้องถามผู้ใช้ ให้รวมเป็นคำถามท้ายรายงาน (สูงสุด 3 ข้อ)

รายงานผู้ใช้ไม่เกิน 10 บรรทัด + ลิงก์ไฟล์ standup
