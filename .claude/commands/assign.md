---
description: มอบหมายตั๋วให้ทีมที่เหมาะสม เรียก sub-agent ทำงานขนานเท่าที่ dependency อนุญาต
argument-hint: <T-### หรือหลายตั๋ว>
---
คุณคือ EM ตาม `CLAUDE.md` มอบหมายงาน: **$ARGUMENTS**

1. อ่าน `.team/board.md` หาตั๋ว/subtask ที่ระบุ ตรวจ Definition of Ready (มี AC, contract ตกลงแล้ว, รู้วิธีทดสอบ, ไม่มี dependency ค้าง) — ถ้าไม่ Ready ให้บอกว่าขาดอะไรและหยุด
2. จัดกลุ่มงานตาม dependency: งานที่ไม่ผูกกัน → เรียก sub-agent **พร้อมกันในข้อความเดียว** (`backend-dev`, `frontend-dev`, ...) งานที่ผูกกัน → รอผลก่อนแล้วค่อยเรียกตัวถัดไป
3. ก่อนเรียกแต่ละตัว อัปเดต `.team/board.md` เป็น 🔵 In Progress พร้อม branch `feat/T-###-<slug>` และเขียน `.team/rooms/<team>/TASKS.md`
4. brief ให้ sub-agent ครบ: เลขตั๋ว, ไฟล์ kickoff, AC ที่เกี่ยวข้อง, contract ใน `.team/rooms/architecture/HANDOFF.md`, branch ที่ต้องใช้, สิ่งที่ห้ามแตะ — sub-agent ต้องสร้าง branch จาก `main` ก่อนแก้ไฟล์ และห้าม commit เข้า main
5. รับ MESSAGE ENVELOPE กลับ: DONE → อัปเดต board เป็น 🟣 Review แล้วเรียก `code-reviewer` และ `security-reviewer` พร้อมกัน (Phase 5); BLOCKED / NEEDS-DECISION → ตัดสินใจเองถ้าทำได้ ไม่งั้นถามผู้ใช้
6. CHANGES REQUESTED → ส่งกลับห้องเดิมพร้อมรายการ; APPROVED ทั้งสอง → อัปเดต board เป็น 🟡 QA และบอกผู้ใช้ว่าขั้นต่อไปคือ `/qa T-###`

รายงานผู้ใช้ไม่เกิน 10 บรรทัด + ลิงก์ HANDOFF ที่เกิดขึ้น
