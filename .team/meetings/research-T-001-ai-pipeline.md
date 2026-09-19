# วิจัย T-001 — AI pipeline (Gemini ผ่าน extension) — "การคิดเบื้องหลังต้องดีกว่านี้"

ผู้เขียน: AI-AUDIT · วันที่: 2026-09-19 · ตั๋ว: T-001 · สถานะ: DONE (read-only audit — ไม่แตะ source)

ไฟล์ที่อ่าน: `docs/05-gemini-prompts.md`, `docs/00-blueprint.md`, `shared/catalog.mjs`, `server/server.mjs`, `server/runner.mjs`, `server/flow-client.mjs`, `extension/src/content/gemini.js`, `test/catalog-locks.test.mjs`, `web/app.js` (เฉพาะส่วน brief/planner)

## 0. ข้อจำกัดที่ยึดตลอดรายงาน (ยืนยันจากโค้ด)

| ข้อจำกัด | หลักฐาน |
|---|---|
| Gemini ถูกเรียกได้ทางเดียว: ยิง `StreamGenerate` จากแท็บ gemini.google.com ของผู้ใช้ — ส่งได้แค่ `prompt` + `cid/rid/rcid` (ห้อง) + `attachments` (ภาพ) + `lang` | `extension/src/content/gemini.js:99-115` |
| **ไม่มี system prompt, ไม่มี function calling, ไม่มี response schema, ไม่มี temperature** — ทุกอย่างต้องอยู่ในข้อความ user turn | `gemini.js:104` (`inner = [[prompt,0,null,att,null,null,0],[lang],[cid,rid,rcid]]`) |
| **เลือกโมเดลไม่ได้** — ใช้ตามที่ผู้ใช้ตั้งไว้ในแท็บ (Flash / Pro / Thinking) ระบบอ่านชื่อได้อย่างเดียว | `gemini.js:32-40` (`currentModel()`), `server.mjs:87` (`gemini.model`) |
| คำตอบยาว **~8,000 ตัวอักษรถูกตัด** แล้ว Gemini สลับ candidate เป็นข้อความสั้น "เกินความสามารถ" | `docs/05-gemini-prompts.md` ข้อ 17, `server.mjs:577-586`, `catalog.mjs:292-294` |
| แนบภาพให้ Gemini ได้ (resumable upload → fileId) — **แต่ปัจจุบัน Brief ไม่เคยแนบ** character sheet/ภาพอ้างอิง | `gemini.js:178-197`, `server.mjs:527-533` (แนบเฉพาะที่ผู้ใช้ลากใส่แชท) |
| ห้อง Gemini = 1 conversation ต่อห้องแชทของเรา; ต่อห้องเดิมได้ (cid/rid/rcid) → **ทำ "บทสนทนาหลายขั้น" ได้จริง** | `server.mjs:536-565` |
| Flow รับได้แค่: `prompt` (text เดียว), `aspect` (portrait/landscape), `model key` (ความยาวฝังในชื่อโมเดล เช่น `abra_r2v_6s`), `seed`, reference images (R2V) หรือ start image (I2V) — **ไม่มี negative prompt แยก, ไม่มี duration field, ไม่มี camera parameter** | `flow-client.mjs:23-24, 174-181, 196-204, 215-222`, `catalog.mjs:23-25` |
| quota Gemini ชนได้ (`GEMINI_LIMITED`) และ Gemini อาจตอบว่างหรือปฏิเสธ (`GEMINI_EMPTY`, `GEMINI_BAD_CONVERSATION`) | `gemini.js:15, 163-169`, `server.mjs:603-604` |

สรุป: "การคิดเบื้องหลัง" ทำได้ **เฉพาะด้วยการออกแบบลำดับ turn + ข้อความ + การ validate/ประกอบฝั่งเรา** เท่านั้น — และนั่นคือสิ่งที่ยังไม่ได้ทำ (ปัจจุบันเป็น 1 turn = ทั้งแผน)

---

## 1. As-is pipeline (ตามที่โค้ดทำจริง)

### 1.1 ลำดับจริง brief → Gemini → JSON → shots → Flow

```
[web] Brief 4 ขั้น (ประเภท / รูปแบบ / ตัวละคร+โลก / ไอเดีย)           app.js:331-400
   └─ กด "วางแผนด้วย Gemini" → PROJECT_CREATE + CHAT_NEW               app.js:954-957
[bridge] brief.prompt → buildBriefPrompt(project) → ส่งกลับให้ UI ใส่ช่องพิมพ์  server.mjs:1036-1038
[web] ผู้ใช้เห็น/แก้ข้อความ แล้วส่ง (fromBrief=true)                   app.js:92-98, 900-903
[bridge] CHAT_SEND → registry.command(GEMINI_GENERATE {prompt,cid,rid,rcid,attachments,lang:"th"})   server.mjs:496-541
[ext]   StreamGenerate ในแท็บ → stream text กลับ (CHAT_CHUNK)           gemini.js:99-171
[bridge] ได้ reply → ถ้า /schema|JSON/ ในคำถาม และมี ```json แต่ parse ไม่ผ่าน
         → continueTruncatedPlan (salvage หัว + ขอช็อตที่เหลือทีละ ≤4 สูงสุด 8 รอบ)   server.mjs:577-586, 1078-1107
         → ถ้ากู้ไม่ได้ → ส่ง "ส่งแผนใหม่ให้ครบ" อัตโนมัติ 1 ครั้ง          server.mjs:584
[web]   ทุกข้อความ assistant ถูก parsePlanFromText → การ์ดเขียว "ใช้แผนนี้/สร้างเรื่องจากแผนนี้"   app.js:476, catalog.mjs:270-290
[bridge] PLAN_APPLY → applyPlan(p, plan): เขียน p.plan{logline,kind,structure}, p.shots[], p.characters (merge ตามชื่อ), p.locations, p.props, planVersion++   server.mjs:651-665, 1050-1073
[web]   ตาราง Shot แก้ได้ทุกช่อง + ปุ่มด่วน PLANNER_QUICK_PROMPTS (ทำให้ดูรู้เรื่อง/ตลก/สั้นลง/เปลี่ยนตอนจบ/แก้ฉาก #)   catalog.mjs:221-227
[bridge] QUEUE_SUBMIT → shotProblems(p) บล็อกถ้า: ไม่มี visual / ไม่มี start,end / บทพูด > 4×sec คำ / ตัวละครไม่มี size,palette   server.mjs:745-752, 1110-1126
[runner] runProject: ห้อง Flow → character sheet ทุกตัว (buildCharacterSheetPrompt) → location plate (≥2 ช็อต) → prop plate
         → ต่อช็อต: ภาพเฟรมแรก (NARWHAL + refs: sheets→plate→props→เฟรมช็อตก่อน) → วิดีโอ I2V/R2V → ประกอบ   runner.mjs:536-716
[catalog] buildShotPrompts(project, shot, opts) → {imagePrompt, videoPrompt} — ฟังก์ชันเดียวกับที่ UI พรีวิว   catalog.mjs:680-786, runner.mjs:621, 661
```

### 1.2 เทมเพลตปัจจุบัน (ย่อ)

**(ก) ข้อความแรกจาก Brief — `buildBriefPrompt(p)`** (`catalog.mjs:230-249`)

```
คุณคือผู้กำกับ แอนิเมเตอร์ และคนเขียนบท วางแผนเรื่อง {Viral|Series|Film} สำหรับ {TikTok|YouTube}
สัดส่วน {9:16} ความยาว {shots×sec} วินาที ({shots} ช็อต × {sec} วินาที) สไตล์ภาพ {imageStyle} โทน {tone} ภาษาพูด: {ภาษาไทย}
ตัวละคร: {name (look, size: …, colors: …, voice)}, … | "ให้ Gemini เสนอ (ไม่เกิน 3 ตัว)"
ฉากจากคลังที่ล็อกไว้ (ใช้ชื่อและดีไซน์นี้ ห้ามออกแบบใหม่): {locations}
ฉากหลัก/โลก: {world}
เรื่องย่อ/ไอเดีย: {synopsis}
กติกา (สำคัญมาก):
- {PLAN_RULES 24 ข้อ — ภาษาไทย ~5,500 ตัวอักษร}            ← catalog.mjs:186-210
บทพูดต่อช็อตไม่เกิน {3×sec} คำ
ยืนยันอีกครั้ง: dialogue ทุกช็อตต้องใช้ {ภาษาไทย} เท่านั้น ห้ามสลับภาษา
ตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: {planSchemaText(sec)}   ← catalog.mjs:181-185
```

**(ข) PLAN_RULES 24 ข้อ (`catalog.mjs:186-210`) — จัดกลุ่มตามเนื้อหา**

| กลุ่ม | จำนวนข้อ | ตัวอย่าง |
|---|---|---|
| กติกา "Veo/Flow ทำไม่ได้" (1 ช็อต = 1 เหตุการณ์, เฟรมแรกหยุดนิ่งได้, ห้ามข้อความ/ตัวเลข/รูน, ห้ามคำสไตล์, ฟิสิกส์, ห้ามมือเป็นตัวละคร, props ต้องประกาศ) | ~15 | L187-188, 194, 198, 201, 204-209 |
| กติกา continuity/ล็อก (start=end, palette hex, size cm, look นับได้, อารมณ์ค่อยเปลี่ยน, ของเหลว) | ~7 | L191-193, 197, 199, 202-203 |
| **โครงเรื่อง/ไวรัล** | **1 ข้อ** | L189: "ช็อตแรก hook ใน 3 วินาที … ช็อตกลาง = ความพยายาม … ช็อตสุดท้าย = payoff/หักมุม" |
| บทพูด | 1 ข้อ | L190: ≤3 คำ/วิ, speaker 1 คน/ช็อต |
| ความยาว JSON | 1 ข้อ | L200: visual ≤45 คำ, motion ≤40, start/end ≤25 |

→ กติกา 90% เป็น "ข้อห้ามของโมเดลวิดีโอ" ไม่ใช่ "วิธีคิดเรื่องให้ดี" และถูก **ส่งซ้ำทั้งก้อนทุกครั้ง** ที่ขอแผน (Brief L244, qp_plan4 L214, qp_series L215, qp_json L218)

**(ค) ปุ่มด่วนหน้าแชท `QUICK_PROMPTS_DEFAULT`** (`catalog.mjs:212-219`)

| ปุ่ม | ลักษณะ | ปัญหาที่เห็นทันที |
|---|---|---|
| คิดไอเดียไวรัล (L213) | ขอ 5 ไอเดีย free text (hook/เหตุการณ์/payoff/เหตุผล) | ไม่ใช่ JSON → เลือกไม่ได้เชิงโครงสร้าง, ไม่ผูกกับ Brief |
| วางแผน Viral 4 ช็อต (L214) | **hardcode** "9:16 ยาว 32 วินาที = 4 ช็อต × 8" + กติกา + schema(8) | ไม่สนความยาว/แพลตฟอร์มที่ Brief ตั้ง |
| วางแผนซีรีส์ตอนแรก (L215) | hardcode 64 วิ = 8 ช็อต, "3 องก์ … cliffhanger" | เช่นกัน |
| ทำให้ดูรู้เรื่อง (L216) | self-check 9 ข้อแบบผู้กำกับ แล้วส่ง JSON ทั้งแผนใหม่ | เป็นปุ่ม manual, ส่งทั้งแผน → ชนเพดาน 8k อีก |
| ปรับบทพูดให้ต่อกัน (L217) / สรุปเป็น JSON (L218) | ปรับ/สรุป → JSON ทั้งแผน | เช่นกัน |

**(ง) prompt ต่อ/ซ่อมเมื่อ JSON ถูกตัด** — `continuePlanPrompt(fromN,toN)` (`catalog.mjs:362-364`) ขอ `{ "shots": [...] }` ทีละ ≤4 ช็อต; retry ทั้งก้อน `server.mjs:584`

### 1.3 Plan schema ปัจจุบัน (v1) — `planSchemaText` (L181-185) + `validatePlan` (L366-419)

```
{ logline, kind: viral|series|film,
  characters: [{ name, look(EN), size(EN cm + เทียบ), palette(EN ทุกส่วน+hex), voice: เสียงหญิง/ชาย 01-03 }],
  locations:  [{ name(ไทยสั้น), look(EN) }],
  props:      [{ name, look, palette, size, scene }],
  structure:  [{ label, shots:[n] }],                    ← label อิสระ ไม่ validate ไม่ถูกใช้ต่อ
  shots: [{ n, sec: 4|6|8|10, scene, characters[], props[], framing: wide|medium|close,
            visual(EN เฟรมแรก), visual_th, motion(EN), motion_th, continuity(EN),
            start(EN blocking เฟรมแรก), end(EN blocking เฟรมสุดท้าย), dialogue(TH), speaker, sound(EN) }] }
```

สิ่งที่ `validatePlan` ตรวจจริง: มี shots ≥1 (L367), ทุกช็อตมี `visual` (L403) — **เท่านั้น**. ที่เหลือ default เงียบ ๆ: `sec` นอกลิสต์→8 (L386), `framing` ผิด→"" (L397), `characters` ไม่มี→ทุกตัว (L373), `speaker` เดาจาก dialogue (L377-383), `voice` normalize (L412)

### 1.4 บริบทที่ Gemini "ได้" และ "ไม่ได้" ในการวางแผน

| บริบท | ได้? | ที่มา |
|---|---|---|
| ประเภท (Viral/Series/Film), แพลตฟอร์ม (ชื่อ), สัดส่วน, ความยาวรวม, จำนวนช็อต×วินาที, สไตล์, โทน, ภาษาพูด | ✅ | `buildBriefPrompt` L239 (1 บรรทัด) |
| ตัวละคร (ชื่อ/look/size/palette/voice) จากคลัง | ✅ text | L235 |
| **ภาพ character sheet / ภาพอ้างอิง** | ❌ | ไม่แนบ (มีความสามารถที่ `gemini.js:178`) |
| ฉากจากคลัง, world, synopsis | ✅ | L236, 241-243 |
| กติกา Veo 24 ข้อ | ✅ (ซ้ำทุกครั้ง) | L244 |
| **โครงสร้างไวรัลต่อแพลตฟอร์ม** (hook 1–2 วิ, pattern interrupt, payoff, CTA, loop ending, re-hook) | ❌ (มีแค่ "hook ใน 3 วิ + payoff" 1 ข้อ) | L189 |
| **งบเวลาละเอียด** (beat ไหนกี่วิ, sec ที่โมเดลรองรับจริง `apiSeconds`, veo_free บังคับ 8) | ❌ บอกแค่ "4/6/8/10 ผลรวมต้องตรง" | L183 |
| ช็อตก่อนหน้า / แผนเวอร์ชันก่อน | ✅ โดยนัย (อยู่ในห้องเดิม) — แต่ไม่มีการสรุป/ย้ำ | `server.mjs:536` |
| Style bible / เจตนาของ channel / รสนิยมผู้ใช้ / แผนเก่าที่ชอบ | ❌ | — |
| ตัวอย่างแผนที่ดี (few-shot) | ❌ | — |
| ผล validate ของเรา (ช่องไหนผิด) | ❌ — retry บอกแค่ "JSON ถูกตัด/ไม่ถูกต้อง" | `server.mjs:584` |

### 1.5 การคอมไพล์ prompt ไป Flow (`buildShotPrompts`, `catalog.mjs:680-786`)

- **ภาพเฟรมแรก** (L732-755): `film still` → STYLE → `FRAME: {visual}` → `FRAMING (wide/medium/close)` → BLOCKING (start + "The previous shot ended with: {prev.end}") → PHYSICS → SCALE LOCK → CAST(=reference image i) → CAST/DESIGN/COLOR LOCK → NO EXTRA OBJECTS → PROP LOCK → SETTING (plate = reference image k) → CONTINUITY (เฟรมช็อตก่อน ถ้าแนบ) → EFFECTS → no text
- **วิดีโอ** (L764-784): one continuous N-second shot → STYLE → `ACTION: {motion}` → START/END → PHYSICS → SCALE → CAST → LOCKs → NO NEW OBJECTS → PROP → `CAMERA: one {framing} at eye level, locked off or moving slowly` → SETTING → EFFECTS → AUDIO (speaker/voice/dialogue ตรงตัว) → anatomy/no text
- reference ที่แนบให้ภาพ: sheets → location plate → prop plates → **เฟรมช็อตก่อน (เฉพาะ lanes=1)** (`runner.mjs:603, 615-620`) — วิดีโอไม่ได้เฟรมช็อตก่อนเลย (`runner.mjs:661`)
- สิ่งที่ Gemini free text ยังหลุดเข้า prompt ตรง ๆ: `visual`, `motion`, `start`, `end`, `continuity`, `sound`, `look` (ผ่าน `sanitizeLook`/`stripStyleWords` เท่านั้น)

---
## 2. จุดอ่อน (พร้อมหลักฐาน file:line)

เรียงตามผลกระทบต่อ "ความดีของเรื่อง" ที่ผู้ใช้จะเห็น

### W1 — วางแผนทีเดียวจบใน 1 turn ไม่มีขั้น outline/beat (สาเหตุรากของเกือบทุกข้อถัดไป)
- `buildBriefPrompt` ขอ "logline + ตัวละคร + ฉาก + props + structure + ทุกช็อตครบทุกฟิลด์" ในคำตอบเดียว (`catalog.mjs:238-248`)
- Gemini ต้อง "คิดเรื่อง" และ "เขียน prompt ภาพ 8 ฟิลด์/ช็อต" พร้อมกัน → คุณภาพเรื่องถูกเบียดด้วยงานเขียน prompt; ยิ่งช็อตเยอะยิ่งชนเพดาน 8k (`docs/05` ข้อ 17) แล้วเราไปแก้ด้วยการ "ขอต่อ" (`server.mjs:1078-1107`) แทนที่จะแยกขั้น
- ปุ่ม "คิดไอเดียไวรัล" (L213) ให้ 5 ไอเดียแบบ free text → ไม่มีโครงสร้างให้ผู้ใช้เลือกแล้วส่งต่อ; ปุ่มวางแผน (L214-215) hardcode 32 วิ/64 วิ ไม่ผูก Brief

### W2 — ไม่มี self-critique / revision loop อัตโนมัติ
- "ทำให้ดูรู้เรื่อง" (`catalog.mjs:216, 222`) เป็นปุ่ม manual; หลัง parse แผนสำเร็จ bridge ไม่ทำอะไรต่อ (`server.mjs:577-590` มีแค่ retry เมื่อ JSON พัง)
- `validatePlan` ตรวจแค่ `visual` ไม่ว่าง (`catalog.mjs:403`); `shotProblems` ตรวจตอนส่งคิว (`server.mjs:1110-1126`) แต่ **ผล validate ไม่เคยถูกส่งกลับให้ Gemini แก้** — ผู้ใช้ต้องอ่าน error แล้วพิมพ์เอง
- ไม่มี rubric/คะแนน → ไม่รู้ว่าแผนนี้ "ดีพอ" หรือแค่ "parse ผ่าน"

### W3 — ไม่มีความรู้โครงสร้างไวรัล
- กติกาเรื่องมีข้อเดียว (`catalog.mjs:189`): hook 3 วิ / อุปสรรค / payoff — ไม่มี: hook ใน **1–2 วิแรก + เฟรมแรกต้องเป็นภาพที่หยุดนิ้ว**, pattern interrupt ทุก ~8–10 วิ, "open loop" คำถามค้าง, payoff ที่ตอบ hook ตรง ๆ, **loop ending** (เฟรมสุดท้ายต่อเฟรมแรกได้), CTA ท้ายตอน (blueprint §2 ข้อ 2 ระบุ "CTA ท้ายตอน (Series)" แต่ไม่มีในโค้ด)
- `structure[]` เป็น label อิสระ (`catalog.mjs:404-406`) ไม่ validate ว่ามี hook/payoff และไม่ถูกใช้ตอนเจน (แค่โชว์)
- ไม่มีการกำหนดว่า "ช็อตแรก" ต้องเป็น framing/การกระทำแบบไหน (เช่น ห้ามเปิดด้วย wide establishing ในคลิปสั้น)

### W4 — ไม่มีเทมเพลตต่อแพลตฟอร์ม
- `PLATFORMS` มีแค่ id/label/aspect (`catalog.mjs:86-89`); Brief ส่งแค่ชื่อแพลตฟอร์ม 1 คำ (L239)
- `KINDS.film` เขียนว่า "Act › ซีน › ช็อต" (`catalog.mjs:83`) แต่ schema เป็น shots แบน + structure label — ไม่มี act/sequence/scene, ไม่มี re-hook ทุก 30–45 วิ, ไม่มี cold open, ไม่มี end-card beat สำหรับ YouTube 16:9
- `projectFromPlan` **hardcode `platform:"tiktok", aspect:"9:16"`** เมื่อสร้างโปรเจกต์จากแชท (`web/app.js:971`) → แผน YouTube ที่คุยกันในห้องแชทกลายเป็น TikTok

### W5 — prompt ช็อตขาดคำศัพท์ภาพยนตร์ (cinematography)
- ขนาดช็อตมี 3 ค่า `wide|medium|close` (`catalog.mjs:397, 598-606`); ไม่มี ECU/MCU/OTS/insert/two-shot
- `CAMERA:` ในวิดีโอเป็นประโยคเดียวกันทุกช็อต "at eye level, locked off or moving slowly" (`catalog.mjs:779`); กติกาแผนบังคับมุมกล้อง "eye-level / slight low / slight high" และการเคลื่อน "dolly in / pan / follow / static" เป็นข้อความอิสระใน `motion` (`catalog.mjs:194`) → ระบบไม่รู้ว่าช็อตนี้กล้องทำอะไร จึง validate/สลับจังหวะไม่ได้
- ไม่มีฟิลด์ lens/perspective, lighting per shot (มีเฉพาะใน location.look), เวลาในวัน, transition เข้า/ออก (cut / match-cut), ไม่มีกฎกันซ้ำ (medium ติดกัน 5 ช็อต)
- ไม่มี "shot list grammar" ที่บังคับความหลากหลาย: ในคลิปสั้นควรสลับ close ↔ medium ทุกช็อต เพื่อ pattern interrupt

### W6 — continuity ระหว่างช็อตเป็น text-only และครึ่งเดียว
- ต่อเนื่องอาศัย `prev.end` เป็นข้อความ (`catalog.mjs:713-722`); `sameAsPrev` ต้องตรงตัวอักษร (L718) แทบไม่เคยจริง
- เฟรมช็อตก่อนแนบเป็น reference ได้ **เฉพาะภาพ** และเฉพาะ lanes=1 (`runner.mjs:603, 619-620, 696`); **วิดีโอไม่ได้รับเฟรม/ข้อมูลช็อตก่อนเลย** (`runner.mjs:661` เรียก `buildShotPrompts` โดยไม่มี `prevFrame`)
- ไม่มีการจัดกลุ่ม "ซีน" (สถานที่+เวลา+แสงเดียวกัน) → แสง/เวลาในวันหลุดระหว่างช็อตในซีนเดียวกัน (blueprint §6 เสนอ B/C แต่ยังไม่ทำ)
- `continuity` เป็น free text ไม่มีโครง (อะไรถูกถือ/สภาพของเหลว/อารมณ์) แม้กติกาจะขอ (L202-203)

### W7 — ตัวละครเพี้ยน (description drift)
- look/size/palette ถูก "แต่ง" ใหม่ทุกครั้งที่ขอแผน (Gemini เขียนใหม่ใน JSON) แล้ว `applyPlan` merge ตามชื่อ: `look` เดิมชนะ แต่ `size/palette` ของใหม่ทับ (`server.mjs:1059`) → เปลี่ยนแผน = เปลี่ยนสี
- ตัวละครที่ถูกอ้างในช็อตแต่ไม่อยู่ใน characters ถูกสร้างด้วย `look:""` (`server.mjs:1060`, `runner.mjs:309`) → character sheet ว่างเปล่า
- Gemini ไม่เคยเห็นภาพ sheet ที่เจนแล้ว (ไม่แนบ) → เขียน look ขัดกับภาพจริงในรอบถัดไป; `sanitizeLook` ตัดคำสไตล์/รูน (`catalog.mjs:145-151`) แต่ตัด "แขนใบไม้" ที่ทำให้หน้าหายไม่ได้
- ไม่มี "character bible" (บุคลิก/วิธีพูด/ท่าประจำ) → บทพูดไม่มีเสียงเฉพาะตัว, voice มีแค่ 6 preset (`catalog.mjs:154`)

### W8 — เวลาบทพูด/การกระทำไม่ถูกตรวจกับ sec จริง
- `dialogueLimits`: เตือน 3 คำ/วิ บล็อก **4 คำ/วิ** (`catalog.mjs:75-78`) — 8 วิ = 32 คำ ก่อนบล็อก ทั้งที่ ref2 วัดได้ 2.5–3.5 → Veo พูดไม่ทัน/เร่ง; นับด้วย `Intl.Segmenter` (`server.mjs:1128-1137`) ซึ่งนับ "คำ" ไม่ใช่พยางค์ (คำไทยหลายพยางค์ยาวกว่า)
- ไม่ตรวจว่า **dialogue + motion** อยู่ใน sec เดียวกันได้ (พูด 20 คำ + เดินข้ามห้อง + เปิดตู้ ใน 8 วิ)
- `veo_free` บังคับ 8 วิทุกช็อต (`catalog.mjs:14, 41`) แต่แผนอาจวาง 4 วิ → คลิปจริงยาวกว่าแผน 2 เท่า; `applyPlan` เขียน `targetSeconds` ทับจากผลรวม shots (`server.mjs:1055`) → ความยาวที่ผู้ใช้ขอหายเงียบ ๆ ไม่มีเตือน

### W9 — JSON robustness ยังเป็น "ซ่อม" ไม่ใช่ "ป้องกัน"
- ตรวจว่า "ขอแผน" ด้วย regex `/schema|JSON/i` บนข้อความผู้ใช้ (`server.mjs:577`) → ข้อความที่มีคำว่า JSON แต่ไม่ได้ขอแผนก็เข้า loop; ข้อความ Brief ที่ผู้ใช้แก้จนคำหายก็หลุด
- ขอทั้งแผนในคำตอบเดียวแม้รู้เพดาน 8k → ต้อง continue สูงสุด 8 รอบ (`server.mjs:1085-1093`) แต่ละรอบ Gemini อาจเปลี่ยน n/ชื่อ; retry ทั้งก้อน (L584) บอกแค่ "ถูกตัด"
- `parsePlanFromText` เลือก "ตัวหลังสุดที่ผ่าน" (`catalog.mjs:280-288`) — ถ้า Gemini ใส่ JSON ตัวอย่างสั้น ๆ ท้ายข้อความจะชนะแผนจริง
- ไม่มี `schemaVersion` ใน plan/project; ฟิลด์ผิด default เงียบ (`catalog.mjs:386, 397`) ไม่มี error list ต่อฟิลด์ที่ส่งกลับ Gemini ได้
- ไม่ validate: `scene ∈ locations`, `characters ⊆ characters`, `props ⊆ props`, `start(n) ≈ end(n-1)`, ผลรวม sec = target — ทั้งที่กติกาสั่งไว้ทุกข้อ (L193, 199, 209)

### W10 — ไม่มีการให้คะแนน/เลือกจากหลายทางเลือก
- 1 คำขอ = 1 แผน; "คิดไอเดียไวรัล" ให้ 5 ไอเดียแต่เลือกต่อไม่ได้เชิงโครงสร้าง (L213); ไม่มี "3 มุมเล่า → ผู้ใช้เลือก", ไม่มี rubric (hook/ชัดเจน/จังหวะ/continuity/payoff/ทำได้จริง)

### W11 — ไม่มีความจำรสนิยม/โปรเจกต์เก่า
- คลังมีแค่ characters/locations (`server.mjs:1057-1071`, `project.characterUse`/`locationUse` L713-731); ไม่มี "แผนที่เคยชอบ", "โทน/มุกที่เวิร์ก", "สิ่งที่ผู้ใช้แก้บ่อย" ถูกสรุปกลับเข้า prompt; ห้องแชทผูกโปรเจกต์ → ความรู้ไม่ข้ามโปรเจกต์

### W12 — อื่น ๆ ที่พบ
| ประเด็น | หลักฐาน | ผล |
|---|---|---|
| โมเดล Gemini ในแท็บไม่ถูกตรวจ (Flash ↔ Pro/Thinking คุณภาพต่างมาก) | `gemini.js:32-40`, `server.mjs:87` มีค่า `model` แต่ UI ไม่เตือน | แผนคุณภาพแกว่งตามแท็บ |
| PLAN_RULES ~5.5k ตัวอักษรถูกส่งซ้ำทุก turn ที่ขอ JSON | `catalog.mjs:211, 214-218, 244` | กินโควตา/ความสนใจ, ดันเนื้อเรื่องออก; ไม่มี digest สั้น |
| `lang:"th"` ตายตัว | `server.mjs:539` | โปรเจกต์ภาษาอังกฤษยังคุยไทย (ไม่ร้ายแรง) |
| ไม่มี few-shot ตัวอย่างช็อตที่ดี/ไม่ดี | ทุก template | Gemini ตีความ "เฟรมแรก" vs "สรุปช็อต" ผิดซ้ำ (docs/05 ข้อ 1) |
| `kind: film` ไม่มี pipeline ต่างจาก viral (นอกจากจำนวนช็อต) | `catalog.mjs:411`, `buildBriefPrompt` | หนัง 5 นาที = ช็อต 38 ตัวเรียงกันไม่มีซีน |
| `sound` free text ไม่มีเพลง/ambience ระดับซีน | `catalog.mjs:758-759` | เสียงแวดล้อมไม่ต่อกันข้ามช็อต |
| Gemini ไม่เห็นภาพ sheet/plate ที่เจนจริง แม้แนบได้ | `gemini.js:178`, `server.mjs:527` | รอบแก้แผนไม่รู้ว่าดีไซน์จริงเป็นอย่างไร |
| `wantsPlan`+continue ทำงานใน handler เดียวกับแชทธรรมดา | `server.mjs:577-590` | ยากจะต่อขั้นใหม่ (stage state ไม่มี) |

---
