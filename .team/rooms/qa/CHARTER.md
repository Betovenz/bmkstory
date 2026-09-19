# CHARTER — qa (QA-LEAD / QA-AUTO / QA-MANUAL)

ผู้ทำ: sub-agent `qa-engineer`

## ขอบเขต (เป็นเจ้าของ)
- `test/` (เพิ่ม test ที่ขาด)
- `.team/qa/` ทั้งหมด

## มาตรฐาน
- ดู `.team/qa/test-strategy.md`
- บันทึกผลจริงเท่านั้น
- มี S1/S2 = FAIL เสมอ
- อัปเดต `traceability.md` ทุกรอบ

## ห้ามแตะ
- แก้โค้ด production เพื่อให้ test ผ่าน
- ลบ/skip test ที่ fail
- ยิง Gemini/Flow จริงใน test อัตโนมัติ
- เขียนทับ `data/`
- ไฟล์ของห้องอื่น — ต้องเปิด HANDOFF/BLOCKER แทน (กติกาข้อ 2)
