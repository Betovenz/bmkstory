# BMKODE STORY v0.2.0 — สิ่งที่มีครบในเวอร์ชันนี้ + ตรวจสอบ pipeline

## A. รายการที่เพิ่มในรอบ "ทำให้สมบูรณ์" (11 ก.ย. 2026)

| # | เพิ่ม | ที่ไหน | สถานะ |
|---|---|---|---|
| 1 | **ffmpeg ใช้งานได้จริง** — ffmpeg.wasm (`tools/media-core`, @ffmpeg/core 0.12) ไม่ต้องติดตั้งอะไร; ถ้ามี `ffmpeg.exe` ตั้ง path ในตั้งค่า → เร็วกว่ามาก | `server/assemble.mjs` | ✅ ทดสอบ 4 คลิป → 32 วิ H.264/AAC |
| 2 | **merge แล้วมีเสียง** — คงเสียงพูดทุกคลิป (aresample 44.1k stereo), คลิปไม่มีเสียงใส่ silence, ตรวจผลลัพธ์ต้องมี AAC | `assemble.mjs` `buildGraph` | ✅ `hasAudio: true` |
| 3 | **เพลงประกอบ** — อัปโหลด mp3/m4a/wav/ogg (`PUT /api/music`), loop ให้ยาวพอ, ผสมใต้เสียงพูด (volume ตั้งได้, fade out 2 วิท้าย) | ผลงาน → ประกอบ → เพลงประกอบ | ✅ ทดสอบผสมแล้ว |
| 4 | **ประกอบอัตโนมัติ** หลังเจนช็อตครบ (ค่าเริ่มต้น "auto" = ffmpeg → ถ้าล้มใช้ Flow concat) | `runner.assemble` | ✅ |
| 5 | **ปุ่มประกอบเอง** ยังอยู่ — เลือกวิธี (อัตโนมัติ / ffmpeg / Flow concat), เพลง, ระดับเสียง, ส่งออก 9:16 และ/หรือ 16:9 (pad) | หน้าผลงาน | ✅ |
| 6 | **ซับไตเติล .srt** จากบทพูดของช็อต (สร้างทุกครั้งที่ประกอบ ดาวน์โหลดคู่คลิปไปอัปโหลด TikTok/YouTube) | `buildSrt` | ✅ |
| 7 | ffmpeg รันใน **worker thread** — bridge ไม่ค้างระหว่างประกอบ, แสดงเวลา `ffmpeg 00:00:12.23` สด, Stop ยกเลิกได้ | `server/assemble-worker.mjs` | ✅ |
| 8 | **เปิดโฟลเดอร์** (explorer) และ **Export** (ดาวน์โหลด final) ทำงานจริง | หน้าผลงาน / ประวัติ | ✅ |
| 9 | **หน้าประวัติ** ใช้งานได้ — ทุกโปรเจกต์ สถานะ ช็อต เครดิต เวลา ลิงก์ final/โฟลเดอร์ | `pageHistory` | ✅ |
| 10 | Dashboard "ใช้ไป n เครดิต" นับจริงจากวิดีโอที่เสียเครดิตวันนี้ | `stats()` | ✅ |
| 11 | ตั้งค่า → การเจน: วิธีประกอบอัตโนมัติ, path ffmpeg.exe, ระดับเสียงเพลง | ตั้งค่า | ✅ |

## B. ตรวจสอบ pipeline การสร้าง (สิ่งที่มีแล้ว)

```
Brief (ไทย default) → Gemini วางแผน (JSON schema, look ตัวละครละเอียด) → ตาราง Shot (แก้ก่อนเจน, ตัวนับคำ, เครดิตไม่บล็อก)
→ Run: ห้อง Flow → [ตัวละคร] sheet ทุกตัว (NARWHAL 3:4 สไตล์ตามโปรเจกต์, ฟรี) → ต่อช็อต: ภาพ storyboard (แนบ sheet ของตัวที่อยู่ในช็อต + IDENTITY LOCK)
→ วิดีโอ R2V (Veo Lite ฟรี / Omni Flash) prompt ย้ำ "Thai only" + บทพูดเป๊ะ → checkpoint/poll/ดาวน์โหลด/ตรวจ mp4
→ ประกอบอัตโนมัติ (ffmpeg + เสียง + .srt) → Documents/BMKODE STORY/<orderNo>/final/
```
กันพัง: 403 reCAPTCHA → refresh+resubmit · FAILED definitive → seed ใหม่ · network/timeout ระหว่าง poll → poll ต่อ (ไม่ส่งซ้ำ) · retry 3 ในห้อง → ห้องใหม่ (re-upload sheet) ≤3 ห้อง · Stop ทันที · แท็บ Flow ถูก memory-saver ทิ้ง → ปลุกเอง

## C. ที่ยังไม่มี / ควรเพิ่มถัดไป (เรียงตามคุ้มค่า)

1. **โพสต์ TikTok / YouTube** (เฟส 3) — ปุ่ม "โพสต์" ยังเป็น empty state; TikTok ผ่าน extension (ยกจาก ref1 `tiktok-publisher.js`), YouTube ผ่าน Data API + caption/hashtag ให้ Gemini เขียน
2. **ซับไตเติลฝังในภาพ (burn-in)** — wasm ไม่มีฟอนต์ไทย; ทำได้เมื่อมี `ffmpeg.exe` + ฟอนต์ (Noto Sans Thai) — ตอนนี้ให้ .srt แทน
3. **Film mode** — จัดกลุ่ม Act › ซีน › ช็อต ในตาราง + "โหมดเนียนในซีน" (Flow Extend / last-frame carry) ยังเป็น checkbox เฉย ๆ
4. **ตรวจความเหมือนตัวละครอัตโนมัติ** — ตอนนี้พึ่ง IDENTITY LOCK + sheet; ถ้ายังหลุด เพิ่ม "เจนภาพ 2 ตัวเลือกให้เลือก" ต่อช็อต
5. **เครดิต Flow จริง** — endpoint `/v1/credits` ตอบเป็นครั้งคราว; อ่านจากหน้า Flow ผ่าน extension จะแม่นกว่า (ref3 ทำแบบนี้)
6. **ffmpeg.exe** — ติดตั้ง (`winget install Gyan.FFmpeg`) แล้วใส่ path ในตั้งค่า → ประกอบเร็วขึ้น ~20 เท่า + burn-in ซับได้
7. Gemini API key สำรอง (adapter ที่ 2) เมื่อ Gemini web ชนขีดจำกัด
8. ประวัติ: กรอง/ค้นหา, ลบโปรเจกต์หลายรายการ, error explain ภาษาไทย
9. Portable build (bat + node แบบพกพา) เหมือน ref1/ref2
