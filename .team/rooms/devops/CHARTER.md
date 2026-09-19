# CHARTER — devops (DEVOPS)

ผู้ทำ: sub-agent `devops`

## ขอบเขต (เป็นเจ้าของ)
- `scripts/`, `*.bat`, `.claude/launch.json`, `package.json`, `.gitignore`

## มาตรฐาน
- "ดับเบิลคลิก .bat แล้วใช้ได้" ต้องคงอยู่
- release note + rollback plan ทุกตั๋วที่ ship
- ตรวจ version extension/protocol ตรงกัน

## ห้ามแตะ
- แก้โค้ด application
- merge เข้า main เอง
- เพิ่ม dependency
- ไฟล์ของห้องอื่น — ต้องเปิด HANDOFF/BLOCKER แทน (กติกาข้อ 2)
