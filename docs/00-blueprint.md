# BMKODE STORY — Blueprint (ร่างโครงรอบแรก)

> สร้างคลิปไวรัล TikTok (16–60 วิ) และเรื่องราวยาว (ละคร/หนัง/อนิเมชั่น หลายนาที) สำหรับ YouTube
> จากคลิป Google Flow ฉากละ ~8 วิ โดยให้ Gemini เป็นคนวางแผนเรื่อง

อ้างอิง (อ่านครบแล้ว):
- ref1 `Test\Blue Viral Beta` — สเปก Flow ที่วัดจริง (`docs/flow-story-generator-spec.md`), error model, recovery
- ref2 `Test\Blue SP_ai` — Flow client แบบ Node ล้วน + Flow concat API + AbortController ต่อ job
- ref3 `Aotutik\build_no_login` — feature set (Loop/Extend/Storyboard, TikTok post, คลังตัวละคร)
- `Downloads\gemi.har` — Gemini web (gemini.google.com) StreamGenerate / ProcessFile / upload

---

## 1. สิ่งที่ผู้ใช้ทำได้ (product scope)

| โหมด | ความยาว | เจนยังไง | ปลายทาง |
|---|---|---|---|
| **Viral** | 16 / 24 / 32 / 40 / 60 วิ (ผู้ใช้กำหนด) | N ฉาก × 8 วิ (หรือ Omni Flash 4/6/10 วิ ให้ลงตัว) | TikTok 9:16 |
| **Series** | หลายตอน ตอนละ ≤60 วิ | แต่ละตอนคือ Viral 1 ชุด แชร์ตัวละคร/โลกเดียวกัน | TikTok/Shorts เป็นตอน ๆ |
| **Film** | 2–10+ นาที | Act → Sequence → Scene → Shot(8 วิ) หลายสิบช็อต | YouTube 16:9 หรือ 9:16 |

สไตล์ภาพ: photoreal / 3D Pixar / anime / การ์ตูน — เลือกครั้งเดียวต่อโปรเจกต์ ล็อกทุกฉาก

คณิตความยาว: `shots = ceil(targetSeconds / shotSeconds)` — ความยาวจริง = shots × shotSeconds
(Flow เจนได้ 4/6/8/10 วิ ต่อช็อตตามโมเดล — ดู §5)

---

## 2. Pipeline (7 ขั้น)

```
Brief ─► Plan (Gemini) ─► Review/Edit ─► Assets ─► Generate ─► Assemble ─► Publish
 ผู้ใช้     JSON เรื่อง     ผู้ใช้แก้ก่อน    ตัวละคร     Flow queue   concat/ffmpeg  TikTok/YT
                            เสียเครดิต      reference   + recovery   + ซับ/เพลง
```

1. **Brief** — แนว, โทน, ความยาวเป้าหมาย, แพลตฟอร์ม, สไตล์ภาพ, ตัวละคร (ชื่อ/ลักษณะ/เสียง), ภาพอ้างอิง (optional)
2. **Plan** — Gemini คืน JSON: logline → โครง (hook/act) → รายการ shot แต่ละอัน `{ id, seconds, visualPrompt, motionPrompt, dialogue, characters[], continuityNote }`
   - บังคับ dialogue ต่อช็อต ≤ `seconds × 3` คำไทย (ref2 ใช้ 2.5–3.5 คำ/วิ)
   - Hook ใน 3 วิแรก (Viral), CTA ท้ายตอน (Series)
3. **Review/Edit** — ตาราง shot แก้ได้ทุกช่อง, สั่ง Gemini "แก้ฉาก 3 ใหม่" ในห้องเดิม (thread ต่อเนื่อง), ประเมินเครดิตก่อนกด Run
4. **Assets** — เจน Character Sheet 1 ภาพ/ตัวละคร ด้วย Flow image (`NARWHAL`) → upload เป็น reference ทุกฉาก (ref1 pattern)
5. **Generate** — ต่อช็อต: storyboard image (ref character) → video (R2V จาก storyboard) ; checkpoint ทุกขั้น ; recovery ตาม ref1 §9
6. **Assemble** — ≤ ~10 ช็อต: Flow concat (ไม่ต้อง ffmpeg) ; Film: ffmpeg ตัวจริงในเครื่อง + เพลงประกอบ + ซับไตเติล + crop 16:9/9:16
7. **Publish** — TikTok ผ่าน extension (ยกจาก ref1 `tiktok-publisher.js`), YouTube ผ่าน Data API v3 (ทำทีหลัง)

---

## 3. สถาปัตยกรรม (ยึดแบบ ref2 + กฎจาก ref1)

```
Web UI (127.0.0.1:port) ⇄ Bridge (Node, 0 dependency) ⇄ Extension (MV3, 1 ตัว)
                              │                              ├─ แท็บ flow.google.com   : cookie + reCAPTCHA
                              ├─ flow-client.mjs → Flow API  └─ แท็บ gemini.google.com : in-page fetch (§4)
                              ├─ gemini-client.mjs (สั่งผ่าน extension)
                              ├─ planner.mjs (prompt → JSON schema → validate)
                              ├─ runner.mjs (queue, lanes, checkpoints, abort)
                              └─ assemble.mjs (concat / ffmpeg)
data/  bmkode.json (JSON store atomic write)   media/<orderNo>/{character,storyboard,shots,final}/
```

กฎที่ห้ามละเมิด (จาก ref1 ที่วัดมาแล้ว):
- ห้าม serialize `mintCaptcha` — ล็อกเฉพาะ `refreshCaptcha` (ช้า 10 เท่าถ้าล็อกหมด)
- ห้าม navigate แท็บต่อ job — park บนหน้า project ใดก็ได้ครั้งเดียว
- retry ด้วยการรอ ไม่ reload ; 403 recaptcha เช็คก่อน guard "resubmit blocked"
- เก็บ accepted checkpoint ก่อน poll ; `MEDIA_GENERATION_STATUS_FAILED` → เปลี่ยน seed (วิดีโอ) แล้วส่งใหม่
- mediaId ข้ามห้องไม่ได้ — เปิดห้องใหม่ต้อง re-upload artifact
- version extension ใช้ range ไม่ใช่ equality ; bump ทุกครั้งที่แก้
- config อยู่ในไฟล์ฝั่ง bridge ไม่ใช่ localStorage ; media route รองรับ HTTP Range

---

## 4. Gemini — สิ่งที่อ่านได้จาก HAR (ไม่มี secret ในไฟล์นี้)

Endpoint: `POST https://gemini.google.com/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate`
Query: `bl=boq_assistant-bard-web-server_<build>&f.sid=<sid>&hl=th&_reqid=<n>&rt=c`
Body (form): `f.req=[null, JSON(inner)]` + `at=<XSRF 42 ตัว>`

```
inner = [
  [prompt, 0, null, attachments|null, null, null, 0],
  ["th"],
  [conversationId "c_…", responseId "r_…", choiceId "rc_…", …, threadToken]   ← ห้องใหม่ = ["","",""]
  "!<botguard-like token ~2,600 ตัว>",      ← สร้างในหน้า ไม่ใช่ค่าคงที่
  "<32-hex>", null, [0], 1, …, [[turnIndex]], …, "<UUID>", …
]
```
Response: `)]}'` แล้วเป็น chunk แบบ `rt=c` (บรรทัดความยาว + JSON) ; `wrb.fr` payload → `inner[4][0][1][0]` = ข้อความตอบ (markdown) ; `inner[1]` = `[c_, r_]` ใหม่ทุก turn

แนบไฟล์: `POST https://push.clients6.google.com/upload/` (resumable) → คืน path `/contrib_service/ttl_1d/…` → ใส่ใน attachments พร้อม mime + ชื่อไฟล์
Header สำคัญ: `x-goog-ext-525001261-jspb` (คัดลอกทั้งก้อน — คุมโมเดล/feature flags), `x-same-domain: 1`

**ห้อง (thread):** ใช่ — เปิดห้องใหม่ด้วย ids ว่าง แล้วจำ `c_/r_/rc_` ที่ตอบกลับมา ; คุยต่อห้องเดิมด้วยการส่ง ids นั้นกลับไป
→ เก็บ `conversationId` ไว้กับโปรเจกต์ (1 เรื่อง = 1 ห้อง) ; รายการห้องเก่าทั้งหมดของบัญชีต้องใช้ rpcid อีกตัวที่ HAR นี้ไม่ได้จับไว้ (จับตอนโหลด sidebar เพิ่มได้ทีหลัง) แต่ index ฝั่งเราเพียงพอ

**ข้อสังเกตจาก HAR:**
- `VxUbXb` ตอบว่า **บัญชีชนขีดจำกัดแล้ว** ("ใช้งานถึงขีดจำกัดการใช้งานปัจจุบันแล้ว … รีเซ็ต 18 ก.ย.") — ตอนจับ HAR มีการสั่งเจนภาพ 2 ครั้ง (#3, #4) → quota เจนภาพ Gemini หมดง่าย ห้ามพึ่ง Gemini เจนภาพ ใช้ Flow เท่านั้น
- token `!…` ยาว 2,600 ตัว เปลี่ยนทุก request — ถ้าเป็น BotGuard จริง จะปั๊มนอกหน้าไม่ได้ (เหมือน reCAPTCHA ของ Flow)

**แนวทางที่แนะนำ:** ให้ extension ยิง `fetch()` **จากในแท็บ gemini.google.com เอง** (same-origin → ไม่มี CORS, cookie/at/botguard ครบอัตโนมัติ, `at` อ่านจาก `window.WIZ_global_data.SNlM0e`) — เป็น path เดียวกับ ref1 §7.4 (in-page RPC) ; bridge แค่ส่งคำสั่ง `gemini.generate {prompt, conversationId, attachments}` แล้วรับ text กลับ
ทางเลือกสำรอง: Gemini API key (`generativelanguage`) — มี JSON schema output ในตัว เสถียรกว่า ใช้ได้พร้อมกันหลาย key — ทำเป็น adapter ที่ 2 ใต้ interface `StoryPlanner` เดียวกัน

---

## 5. โมเดล Flow ที่ใช้ (codename ตรงกับ ref1/ref2)

| งาน | โมเดล | วิ | เครดิต |
|---|---|---|---|
| Character sheet / storyboard | `NARWHAL` (Nano Banana 2) | — | ต่ำ |
| video R2V 8 วิ ฟรี (Ultra x20) | `veo_3_1_r2v_lite_low_priority` | 8 | 0 |
| video R2V 8 วิ | `veo_3_1_r2v_lite` | 8 | 5 |
| Omni Flash | `abra_r2v_{4,6,8,10}s` | 4–10 | 7/10/12/15 |

Viral 16 วิ = 2×8 ; 30 วิ = 3×10 (abra) หรือ 4×8=32 ; Film 5 นาที ≈ 38 ช็อต × 8 วิ

---

## 6. ความต่อเนื่องของเรื่อง (ปัญหาหลักของ Film)

| วิธี | ต่อเนื่อง | ขนานได้ | ต้นทุน |
|---|---|---|---|
| **A. Character-locked** — ทุกช็อตอ้าง character sheet เดียวกัน, storyboard ใหม่ทุกช็อต | หน้าเดิม ฉากเปลี่ยนได้อิสระ | **ได้ทุกช็อตพร้อมกัน** (ห้องละช็อต) | 1 image + 1 video/ช็อต |
| B. Extend chain — Flow Extended ต่อจากเฟรมสุดท้าย (ref2 `createScene` + `fZytfe`, สูงสุด 3 ฉาก) | เนียนที่สุด | ต้องเรียงลำดับ | video เท่านั้น |
| C. Last-frame carry — ดึงเฟรมสุดท้ายช็อต N เป็น start image ช็อต N+1 (I2V) | ดีในซีนเดียวกัน | เรียงลำดับในซีน | ต้อง extract frame |

แนะนำ: **A เป็นค่าเริ่มต้น** (เร็ว, ขนานได้, พิสูจน์แล้วใน ref1 ที่ 10 โปรเจกต์พร้อมกัน) แล้วให้ planner จัดกลุ่มช็อตเป็น "ซีน" — ภายในซีนเดียวกันใช้ B/C ถ้าผู้ใช้เปิด "โหมดเนียน"

---

## 7. ลำดับสร้าง (milestone)

1. Bridge + Extension skeleton, health/version range, WS, popup
2. Gemini in-page client: ส่งข้อความ / ห้องใหม่ / ห้องเดิม / แนบภาพ → พิสูจน์ได้ text กลับ
3. Planner: prompt template → JSON schema → validate/retry → ตาราง shot ใน UI แก้ได้
4. Flow client (port จาก ref2) : session → room → upload → image → R2V → poll → concat
5. Character sheet + 1 ช็อต end-to-end แล้ว **ดูไฟล์จริง** (verification bar ของ ref1)
6. Queue N ช็อตขนาน + checkpoint + recovery + Stop ทันที
7. Assemble: concat → ffmpeg (เพลง/ซับ/crop) ; export 9:16 และ 16:9
8. Series/Film mode, Publish TikTok, YouTube

---

## 8. คำถามที่ต้องตัดสินก่อนเขียนโค้ด

- [ ] เอา ref2 (Node ล้วน) เป็นฐาน แล้วยก runner/error-model ของ ref1 มาใส่ — หรือแตกจาก ref1 (Next+D1)?  → แนะนำ ref2
- [x] Gemini: **ตัดสินใจแล้ว** — ทำเหมือน Flow คือติดต่อผ่าน extension (in-page fetch ในแท็บ gemini.google.com) ; API key เป็น adapter สำรองภายหลัง
- [ ] Film: ยอมรับความต่อเนื่องระดับ "ตัวละครเดิม ฉากตัดสลับ" (A) ก่อนไหม
- [ ] ffmpeg: ใช้ binary จริงในเครื่อง (ต้องแพ็กมาด้วย) หรือ Flow concat อย่างเดียวในเฟสแรก
- [ ] ชื่อโปรเจกต์/extension/service id (`bmkode-story`?)
