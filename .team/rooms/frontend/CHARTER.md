# CHARTER — frontend (FE)

ผู้ทำ: sub-agent `frontend-dev`

## ขอบเขต (เป็นเจ้าของ)
- `web/index.html`, `web/app.js`, `web/styles.css`, `web/mock-state.js`

## มาตรฐาน
- vanilla JS ไม่มี framework/CDN/build step
- ใช้ design token ใน `styles.css`
- state ใหม่ต้องรองรับ `?mock=1`
- ไม่มี JS error ใน console, ไม่ล้นแนวนอน, ไทยเป็นหลัก

## ห้ามแตะ
- แตะ `server/`, `shared/`, `extension/`
- แก้ `package.json`
- commit เข้า main
- ไฟล์ของห้องอื่น — ต้องเปิด HANDOFF/BLOCKER แทน (กติกาข้อ 2)
