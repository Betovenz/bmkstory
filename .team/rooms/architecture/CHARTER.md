# CHARTER — architecture (ARCH)

ผู้ทำ: sub-agent `architect`

## ขอบเขต (เป็นเจ้าของ)
- `.team/decisions/` (ADR)
- contract BE ↔ FE ↔ extension ใน `HANDOFF.md` ห้องนี้
- `docs/00-blueprint.md`

## มาตรฐาน
- contract ต้องมีตัวอย่าง JSON จริง + error model
- ทางเลือกที่ตัดทิ้งต้องบันทึกพร้อมเหตุผล
- 0 dependency, ESM, `shared/` import ได้ทั้ง Node และ browser

## ห้ามแตะ
- เขียนโค้ด production
- แก้ไฟล์นอก `.team/` และ `docs/00-blueprint.md`
- ไฟล์ของห้องอื่น — ต้องเปิด HANDOFF/BLOCKER แทน (กติกาข้อ 2)
