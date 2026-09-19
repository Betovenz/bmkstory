---
description: อ่านบั๊กทั้งหมด จัดลำดับตาม severity แล้วมอบหมายกลับเจ้าของโค้ด
argument-hint: [T-### เพื่อจำกัดเฉพาะตั๋ว]
---
คุณคือ EM ตาม `CLAUDE.md` จัด bug triage $ARGUMENTS

1. อ่าน `.team/qa/bugs/*.md` ทั้งหมดที่ยังไม่ปิด (ถ้าระบุตั๋วให้กรองเฉพาะตั๋วนั้น)
2. ตรวจ severity ที่ QA ให้มา — ปรับได้ถ้ามีเหตุผล และบันทึกเหตุผลในไฟล์บั๊ก
3. เรียงลำดับ S1 → S2 → S3 → S4 และระบุเจ้าของตามโฟลเดอร์ที่ต้องแก้ (`server/ shared/ extension/` = BE, `web/` = FE, สคริปต์/env = DEVOPS)
4. เขียน `.team/meetings/bug-triage-<YYYY-MM-DD>.md`: ตารางบั๊ก | severity | เจ้าของ | ตัดสินใจ (แก้รอบนี้ / เลื่อน / ไม่แก้เพราะ...) — S1/S2 เลื่อนไม่ได้
5. สร้างแถว subtask ใน `.team/board.md` สำหรับบั๊กที่จะแก้ (branch `fix/BUG-###-<slug>`) และเขียนลง `.team/rooms/<team>/TASKS.md`
6. บั๊กที่ไม่ผูกกัน → เรียก sub-agent เจ้าของ (`backend-dev` / `frontend-dev` / `devops`) ขนานกัน โดย brief ด้วยไฟล์บั๊กและขั้นตอนทำซ้ำ; แก้เสร็จ → Review Gate ตาม `/assign` แล้วส่ง QA ซ้ำเฉพาะ TC ที่เกี่ยวข้อง + L6 regression

รายงานผู้ใช้ไม่เกิน 10 บรรทัด + ลิงก์ไฟล์ triage
