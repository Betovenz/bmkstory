# ติดตั้ง Extension + เทสต์ Gemini จริง

## โหลด extension (ครั้งแรก)
1. เปิด `chrome://extensions` → เปิด **Developer mode** (มุมขวาบน)
2. **Load unpacked** → เลือกโฟลเดอร์ `extension/` ของโปรเจกต์นี้
3. `npm start` (ถ้ายังไม่รัน) → ไอคอน extension กด popup ต้องขึ้น **Bridge เชื่อมต่อแล้ว · พอร์ต 26262**
4. เปิดแท็บ `https://gemini.google.com/app` แล้วล็อกอิน (หรือกด "เปิดแท็บ Gemini" ใน popup)
5. ในแอป pill **Gemini** จะเขียวภายใน 30 วิ (หรือกด pill → รีเฟรชสถานะ)

## ห้องแชท ↔ ห้อง Gemini
- 1 ห้องในแอป = 1 ห้องใน Gemini (เก็บ `cid/rid/rcid` ไว้ใน `data/chats/<id>.json`) — เปิดห้องใหม่ในแอป → ข้อความแรกจะสร้างห้องใหม่ใน Gemini แล้วผูกกันอัตโนมัติ
- หัวห้องโชว์ id ห้อง Gemini (`c_…`) กดแล้วเปิดห้องเดียวกันใน gemini.google.com ได้
- ถ้าห้อง Gemini เดิมใช้ไม่ได้ (ถูกลบใน Gemini / id เสีย) bridge จะเปิดห้อง Gemini ใหม่แล้วผูกใหม่ให้เอง 1 ครั้ง (มี log เตือน)

## ทดสอบ
- หน้า **คุยกับ AI** → ห้องใหม่ → พิมพ์อะไรก็ได้ → ต้องเห็นข้อความทยอยขึ้น (stream) แล้วมีปุ่มคัดลอก
- พิมพ์ "สรุปเป็น JSON แผนเรื่อง" (ปุ่มลัด) → ถ้า Gemini ตอบ JSON ตาม schema จะขึ้นการ์ด **ตรวจพบแผนเรื่อง**
- ปุ่ม 📎 แนบรูป → ส่ง → ดูว่า Gemini เห็นรูป (ผ่าน push.clients6 upload)
- ปุ่ม **หยุด** ระหว่างพิมพ์ → ข้อความล่าสุดต้องขึ้น "หยุดโดยผู้ใช้"

## บัญชี Google หลายบัญชี
- ระบบ**ไม่ผูกกับบัญชีใด** — ทุกครั้งที่เจนจะอ่าน cookie จาก Chrome โปรไฟล์ที่ติดตั้ง Extension: ล็อกอิน Flow ด้วยบัญชีไหนอยู่ก็ใช้บัญชีนั้น (pill Flow โชว์ email ปัจจุบัน เช็คทุก 30 วิ)
- สลับบัญชีกลางโปรเจกต์ได้: ห้อง Flow เดิมเป็นของบัญชีเก่า → เปิดห้องใหม่ให้ อัปโหลดภาพ/sheet ที่มีอยู่ซ้ำ (ไม่เจนใหม่ ไม่เสียเครดิต) แล้วเจนต่อ
- ถ้า Flow ตอบ 401 (บัญชีนั้นยังไม่เปิดใช้ Flow / session เก่า) → ระบบเปิด labs.google/fx + flow.google.com ให้เอง 1 รอบ ถ้ายังไม่ผ่านจะบอกชื่อบัญชีที่ถูกปฏิเสธ → ล็อกอินบัญชีที่ใช้ Flow ได้ในโปรไฟล์นั้น แล้วกด **เชื่อมต่ออีกครั้ง**

## ตอนเข้าแอป / ปุ่มเชื่อมต่ออีกครั้ง
- เข้าแอปครั้งแรก (extension ต่ออยู่) → เปิดแท็บ gemini.google.com/app · labs.google/fx · flow.google.com ให้เองเบื้องหลัง
- ตอนเริ่มเจน → แท็บ Flow เด้งขึ้นหน้าอัตโนมัติ (เพื่อ mint reCAPTCHA บนหน้า project)
- ปุ่ม **เชื่อมต่ออีกครั้ง** (หัวหน้าโปรเจกต์ / popover ของ pill / หน้าคิว) → รีโหลด 3 แท็บนั้น (ต่ออายุ session) → harvest cookie ใหม่ → ตรวจสถานะ

## หลัง bridge รีสตาร์ท
extension ลองต่อกลับเองทุก 5 วิ (ขณะตื่น) / 15 วิ (แท็บ Gemini สะกิด) / 30 วิ (alarm) — ถ้า popup ยังแดงเกิน 1 นาที กด **เชื่อมต่อใหม่** ใน popup (บรรทัด "ลองต่อล่าสุด" บอกว่ามันพยายามอยู่ไหม)

## ถ้าพัง ให้ดู
- **Log dock → Dev**: บรรทัด `gemini.generate` มี ms และ error จริงจาก content script
- popup ของ extension: "version ไม่ตรง" = แก้ `extension/manifest.json` กับ `shared/protocol.mjs` (`EXTENSION_VERSION`) ให้ตรงกัน
- error `GEMINI_SIGNED_OUT` = แท็บยังไม่ล็อกอิน / `at` token อ่านไม่ได้ (Google อาจเปลี่ยนโครงหน้า — เปิด DevTools ในแท็บ Gemini แล้วเช็ค `WIZ_global_data.SNlM0e`)
- error `GEMINI_EMPTY` = request ถูกรับแต่ไม่มีข้อความ — เป็นไปได้ว่า Gemini ต้องการ token `!…` (BotGuard) ใน f.req; ส่ง log Dev มาให้ดู จะเพิ่ม MAIN-world hook ให้
- **แก้โค้ดใน `extension/` แล้วต้องกด Reload ที่ chrome://extensions ทุกครั้ง และ bump version**

## เทสต์โดยไม่เปิด Chrome
```bash
node server/fake-extension.mjs            # ตอบ Gemini จำลอง (พิมพ์คำว่า "วางแผน"/"json" ได้แผน JSON)
node server/fake-extension.mjs --limited  # จำลองชนขีดจำกัด
node server/fake-extension.mjs --offline-gemini
npm test                                  # unit test ของ registry
```
