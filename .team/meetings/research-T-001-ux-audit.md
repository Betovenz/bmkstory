# Research T-001 — UX Audit: ทำไม UI ถึง "งง กดตรงนี้ไปโผล่ตรงนั้น"

> ผู้ตรวจ: UX-AUDIT · ตั๋ว: T-001 · วันที่: 2026-09-19
> แหล่งที่อ่าน: `web/app.js` (1100 บรรทัด — state `S`, `render()`, `go()`, `actions`, `remember()/restoreUi()`), `web/index.html`, `web/styles.css`, `web/mock-state.js`, `docs/01-ui-plan.md`, `server/server.mjs` (ส่วน `activity()` และ `MSG.UI_REMEMBER`)
> วิธีตรวจ: เดินตามทุก `data-act` → `actions[...]` → `go()`/การเปลี่ยน `S.page/S.projView/S.projectList/S.projectId/S.outputId/S.brief/S.chatId` และทุก push จาก bridge ที่เปลี่ยนหน้าเอง (`project.created`, `brief.prompt`, `chat.created`) · ไม่ได้แก้ไฟล์ต้นทางใด ๆ
> เลขบรรทัดทั้งหมดอ้างอิง `web/app.js` เว้นแต่ระบุไฟล์อื่น

## สรุปสั้น (TL;DR)

คำบ่นของเจ้าของ "กดตรงนี้ไปโผล่ตรงนั้น" ตรงกับโค้ดจริง — ต้นเหตุหลักมี 4 อย่าง

1. **ปุ่มเดียวพาไปคนละหน้าตาม state ที่มองไม่เห็น** — `openProject` (L929) เลือกหน้าปลายทางจาก `NEXT_TH[p.status]` (L138): การ์ดโปรเจกต์ใบเดียวกันพาไป Brief / โปรเจกต์ / คิว (หน้ารวมทุกโปรเจกต์) / ผลงาน แล้วแต่ status และผู้ใช้ไม่รู้ล่วงหน้า
2. **"แถบขั้นตอน" ในหน้าโปรเจกต์ (Brief · วางแผน · ตาราง Shot · คิว · ผลงาน) มี 5 ปุ่ม แต่ 3 ปุ่มพาออกจากโปรเจกต์ไปหน้าระดับบนสุด** (`projView` L972) แล้วแถบขั้นตอนก็หายไป ไม่มีปุ่มกลับ
3. **state ซ่อนที่ค้างข้ามหน้าและข้ามการเปิดแอป** (`S.brief`, `S.chatId`, `S.outputId`, `S.projectId` ≠ `S.outputId`, `S.projView`, filter ค้นหา ฯลฯ) ทำให้ปุ่มเมนูเดิมพาไปคนละที่ในแต่ละครั้ง เช่น เมนู "สร้างเรื่อง" เปิดหน้า "แก้ Brief" ของโปรเจกต์เก่า, เมนู "คุยกับ AI" เปิดห้องวางแผนของโปรเจกต์พร้อมปุ่ม "สร้างเรื่องจากแผนนี้" (สร้างโปรเจกต์ซ้ำ)
4. **การเปลี่ยนหน้าแบบ async จาก bridge** (`brief.prompt` L92–98, `project.created` L81–84) — ผู้ใช้กดปุ่มแล้วไม่มีอะไรเกิดขึ้นทันที แล้วจู่ ๆ หน้าเปลี่ยนเองภายหลัง (หรือถูกดึงกลับมาหลังจากเดินไปหน้าอื่นแล้ว)

---

## 1. แผนที่การนำทางตามที่เป็นอยู่ (As-Is)

### 1.1 หน้าและมุมมองย่อย

| `S.page` | เมนูซ้าย (L257–258) | หัวเรื่องจริงบนหน้า | มุมมองย่อย / state ที่กำหนดสิ่งที่เห็น | render |
|---|---|---|---|---|
| `dashboard` | Dashboard | "วันนี้จะเล่าเรื่องอะไรดี?" (ทักทาย ไม่มีชื่อหน้า) | — | `pageDashboard` L275 |
| `brief` | สร้างเรื่อง | "สร้างเรื่องใหม่" หรือ "แก้ Brief" (L406 — ขึ้นกับ `S.brief.projectId`) | `S.briefStep` 1–4, `S.brief` (ร่างที่ค้างอยู่ — ถ้า `null` จะสร้างร่างเปล่าใหม่ L330) | `pageBrief` L329 |
| `chat` | คุยกับ AI | ไม่มี h1 (ชื่อห้องแทน) | `S.chatId` — ถ้าว่างจะเลือกห้องอิสระห้องแรกเอง L480 | `pageChat` L479 |
| `project` | โปรเจกต์ | list: "โปรเจกต์" · detail: ชื่อโปรเจกต์ | `S.projectList` (true = รายการ) · `S.projectId` · `S.projView` = `planner` \| `shots` (แถบขั้นตอนมี 5 ปุ่มแต่ render ได้แค่ 2 มุมมอง L526) · `S.projectFilter` | `pageProject` L515, `projectListView` L491, `plannerView` L529, `shotsView` L551 |
| `characters` | ตัวละคร | "ตัวละคร" | `S.charFilter` (ค้นหา) · modal สร้าง/แก้ | `pageCharacters` L636 |
| `queue` | คิว | "คิว" (รวมทุกโปรเจกต์ ไม่มี filter) | — | `pageQueue` L650 |
| `output` | ผลงาน | gallery: "ผลงาน" · detail: ชื่อโปรเจกต์ | `S.outputId` (null = gallery) · `S.tlSelected` · `S.assemble[id]` | `pageOutput` L694 |
| `post` | โพสต์ | "โพสต์" (placeholder เฟส 3) | — | `pageLater` L782 |
| `history` | ประวัติ | "ประวัติ" (จริง ๆ คือรายการโปรเจกต์เรียงตาม updatedAt) | — | `pageHistory` L767 |
| `settings` | ตั้งค่า (+ ไอคอนเฟืองใน header L253) | "ตั้งค่า" | `S.settingsTab` 6 แท็บ | `pageSettings` L739 |

### 1.2 ตารางการเปลี่ยนหน้า (trigger → จาก → ไป → ผลข้างเคียงต่อ state)

ตัวย่อ: PL = `S.projectList`, PV = `S.projView`, PID = `S.projectId`, OID = `S.outputId`, B = `S.brief`, CID = `S.chatId`

| # | trigger (`data-act` / event) | อยู่ที่ | บรรทัด | ไปที่ | ผลข้างเคียง |
|---|---|---|---|---|---|
| N1 | `go` (เมนูซ้ายทุกปุ่ม, เฟือง header, ปุ่ม "ไป…" ใน empty state) | ทุกหน้า | L915, L849 | `S.page = arg` | `openPill=null`; **เฉพาะ** `arg==="project"` → PL=true · ส่วน `brief`/`chat`/`output` **ไม่รีเซ็ต** B / CID / OID → หน้าปลายทางขึ้นกับ state ค้าง |
| N2 | `newBrief` ("สร้างเรื่องใหม่" ใน dashboard L281, project list L509) | dashboard, project list | L928 | brief ขั้น 1 | B = ร่างเปล่าใหม่ |
| N3 | `openProject` (การ์ดโปรเจกต์ dashboard L301, "ทำต่อ" L281, การ์ดใน project list L501, แถวใน history L769, "เปิดโปรเจกต์" ท้ายการ์ดคิว L680) | 5 จุด | L929 | **ขึ้นกับ `NEXT_TH[p.status]` L138:** `brief`→ page brief (B=briefFromProject, step 1) · `planning`→ project/planner · `storyboard`→ project/shots · `queued/generating/failed/stopped`→ page **queue** (รวมทุกโปรเจกต์) · `assembling/done`→ page **output** detail | PID=p.id, PL=false เสมอ; ถ้าไป output ตั้ง OID=p.id ด้วย |
| N4 | `projView` (แถบขั้นตอนใน header โปรเจกต์ L525, "ใช้แผนนี้ → ตาราง Shot" ในแผงแผน L546, "เรียง" ใน output detail L725) | project detail, output detail | L972 | `planner`/`shots` → อยู่ใน project · `brief` → **page brief** (B=briefFromProject) · `queue` → **page queue** (รวม) · `output` → **page output** detail (OID=PID) | PL=false; ออกจากเปลือกโปรเจกต์ 3 ใน 5 ปุ่ม; แถบขั้นตอนไม่แสดงบนหน้าปลายทาง |
| N5 | `closeProject` (ลูกศรกลับ L524) | project detail | L917 | project list | PL=true (PID ยังค้าง) |
| N6 | `projectFilter` | project list | L916 | อยู่ที่เดิม | `S.projectFilter` (จำข้ามการเปิดแอป) |
| N7 | `data-bind-local="projectId"` (dropdown สลับโปรเจกต์ใน header L522) | project detail | L1075 | อยู่มุมมองเดิม แต่คนละโปรเจกต์ | PID เปลี่ยน; planner จะสลับ CID ให้ตาม `conversationIds.at(-1)` L530 |
| N8 | `briefStep` / `briefPrev` / `briefNext` | brief | L930–932 | ขั้น n | `briefNext` เรียก `briefSave(true)` → ถ้ากรอก "ชื่อ/เรื่องย่อ/โลก/ชื่อตัวละคร" แล้วจะ **สร้างโปรเจกต์เงียบ ๆ** (`PROJECT_CREATE` L326) → push `project.created` L82 ผูก `B.projectId` → หัวเรื่องเปลี่ยนจาก "สร้างเรื่องใหม่" เป็น "แก้ Brief" กลางคัน |
| N9 | `briefPlan` ("วางแผนด้วย Gemini" มี 2 ปุ่ม L400, L409) | brief ขั้น 4 | L954 | **ไม่เปลี่ยนทันที** — ส่ง `PROJECT_CREATE`(ถ้ายังไม่มี) → `CHAT_NEW` → push `chat.created` L86 → ส่ง `brief.prompt` → push `brief.prompt` L92 → **ตอนนั้น**จึง page=project/planner | B=null, PID, PV=planner, PL=false, `plannerDraft[pid]`=prompt จาก Brief · ไม่มี loading/disable ปุ่ม กดซ้ำได้ (สร้างห้องซ้ำ) · ถ้าผู้ใช้เดินไปหน้าอื่นระหว่างรอ จะถูกดึงกลับมา |
| N10 | `newChat` (ปุ่ม "ห้องใหม่" ใน chat L422/L439, planner L437/L537) | chat, planner | L959 | chat: อยู่ที่เดิม เปิดห้องใหม่ · planner: เหมือน N9 ครึ่งหลัง (pendingBriefPrompt → `brief.prompt` → PV=planner, B=null, composer ถูกแทนด้วย prompt จาก Brief ทั้งก้อน) | CID=ห้องใหม่ |
| N11 | `openChat` (คลิกห้องในรายการซ้าย L420 — รวม "ห้องของโปรเจกต์" L425) | chat | L960 | chat (ถ้าไม่ได้อยู่ chat/project) | CID = ห้องนั้น — **ห้องของโปรเจกต์ถูกเปิดในโหมด global** (`chatMain()` ไม่มี projectId) → การ์ดแผนแสดง "สร้างเรื่องจากแผนนี้" แทน "ใช้แผนนี้" (L476) |
| N12 | `projectFromPlan` (การ์ด "ตรวจพบแผนเรื่อง" ใน global chat) | chat | L971 | **ไม่เปลี่ยนทันที** → push `project.created` L83 → project/shots + toast | สร้างโปรเจกต์ใหม่ (platform/aspect ตายตัว tiktok 9:16) ข้าม Brief; ถ้าห้องเป็นของโปรเจกต์อยู่แล้ว = โปรเจกต์ซ้ำ |
| N13 | `applyPlan` (การ์ดแผนใน planner) | project/planner | L970 | project/shots (หลัง state push) | ส่ง `PLAN_APPLY`, PV=shots, toast |
| N14 | `geminiFixShot` | project/shots | L978 | project/planner | `plannerDraft[pid]` = ข้อความขอแก้ช็อต |
| N15 | `submitQueue` → confirm → ตกลง | project/shots | L981 | **page queue** (รวม) | ส่ง `QUEUE_SUBMIT`; กลับมาตาราง Shot ไม่ได้ผ่านการ์ด (ดู N3: status queued → queue) |
| N16 | `resumeProject` ("เจนต่อ" ใน shots L617, "ทำต่อจากที่ค้าง" ในคิว L680) | shots, queue | L993 | page queue | toast |
| N17 | `editShotFromQueue` ("แก้ prompt" ของช็อตที่ล้มเหลว) | queue | L994 | project/shots | PID, `selectedShot` — **ทางเดียว**ที่กลับเข้าตาราง Shot ของโปรเจกต์ที่อยู่ในคิวได้จากหน้าคิว |
| N18 | `openOutput` (การ์ดใน gallery) | output gallery | L996 | output detail | **OID เท่านั้น — PID ไม่เปลี่ยน** |
| N19 | `closeOutput` (ลูกศรกลับ L714) | output detail | L997 | output gallery | OID=null |
| N20 | `data-bind-local="outputId"` (dropdown L715) | output detail | L1075 | detail โปรเจกต์อื่น | OID เท่านั้น |
| N21 | "เรียง" ใน timeline (`projView shots`) | output detail | L725 | project/shots **ของ PID** (อาจไม่ใช่โปรเจกต์ที่กำลังดู) | ดู N18 |
| N22 | `regenShot` (output detail L725, shots L575) | output/shots | L980 | อยู่ที่เดิม | ส่ง `QUEUE_RETRY_SHOT` ด้วย `S.projectId \|\| S.outputId` → **projectId ผิดได้** เมื่อมาจาก gallery |
| N23 | "โพสต์" (`go post`) | output detail | L716 | page post (placeholder) | ปุ่มใน placeholder "ไปหน้าผลงาน" → `go output` → กลับ detail เดิม (OID ค้าง) |
| N24 | `deleteProject` → ตกลง | project header, project list, output card/detail, history | L973 | output → gallery · project → project list · **history → dashboard** | PID=null ถ้าตรงกัน |
| N25 | `resumeActivity` (แถว "ทำต่อจากรอบที่แล้ว" ใน dashboard L290) | dashboard | L927 | `a.page` จาก bridge (`server/server.mjs` L440, L509, L663, L751, L869, L901…) | ตั้ง PID/CID/PV ตาม meta; `page:"brief"` **ไม่ตั้ง B** → `pageBrief` สร้างร่างเปล่า (L330) หรือใช้ B ค้างของโปรเจกต์อื่น; `chat.send` ในห้องโปรเจกต์ให้ `page:"project"` โดยไม่มี `projView` → ใช้ PV ค้าง (อาจโผล่ตาราง Shot แทนแชท) |
| N26 | `settingsTab`, `logTab`, `toggleLog`, `selectShot`, `tlSelect` | — | L1009, L922–923, L974, L995 | อยู่ที่เดิม | จำข้ามการเปิดแอป (ยกเว้น tlSelect) |
| N27 | push `project.created` (จาก bridge) | ทุกหน้า | L81–84 | ถ้ามี B ที่ยังไม่ผูก → ผูก id เงียบ ๆ · ไม่งั้น → **กระโดดไป project/shots + toast** | PID, PV=shots, PL=false |
| N28 | push `brief.prompt` | ทุกหน้า | L92–98 | **กระโดดไป project/planner** ไม่ว่าอยู่หน้าไหน | B=null, PL=false |
| N29 | เปิดแอป → `ui.state` ครั้งแรก → `restoreUi(data.ui)` | boot | L52, L867–895 | หน้าเดิมที่ bridge จำไว้ (`store.data.ui`, `server/server.mjs` L40, L400–404) | คืน page, PID, CID, OID, PV, PL, projectFilter, settingsTab, log open/tab, selectedShot, plannerDraft, chatDraft, assemble, **roomFilter/charFilter**, B (draft หรือ briefFromProject) + briefStep · page brief ที่ไม่มี B → dashboard · แจ้งด้วย toast 3.2 วิ (L894) เท่านั้น |
| N30 | `remember()` | ทุกการเปลี่ยน state ข้างต้น | L853–865 | — | debounce 600 ms + `beforeunload` → `MSG.UI_REMEMBER` |

### 1.3 ลอจิก resume-on-open และ `openProject` โดยละเอียด

**`NEXT_TH` (L138) — ตารางที่ตัดสิน "ทำต่อที่ไหน"**

| status | ป้ายบนการ์ด | ปลายทางจริง | หมายเหตุ |
|---|---|---|---|
| brief | ทำต่อที่ Brief | page `brief` (ออกจากเปลือกโปรเจกต์) | หัวเรื่อง "แก้ Brief" |
| planning | ทำต่อที่วางแผน | project/planner | |
| storyboard | ทำต่อที่ตาราง Shot | project/shots | |
| queued / generating | ดูคิว | page `queue` รวมทุกโปรเจกต์ | ต้องหาโปรเจกต์ตัวเองในรายการเอง |
| failed / stopped | ดูคิว | page `queue` | ป้ายไม่บอกว่าต้อง "แก้"; ถ้าไม่มีช็อต failed จะ**ไม่มีทางกลับตาราง Shot** (N17 เป็นทางเดียว) |
| assembling / done | ดูผลงาน | page `output` detail | ถ้ายังไม่มีคลิป (`pageOutput` L697–699) จะเด้งไป gallery และล้าง OID |

**ลูป "เปิดโปรเจกต์" ในหน้าคิว (L680 → L929):** โปรเจกต์ status `generating/queued/failed/stopped` → `NEXT_TH` → `go("queue")` → หน้าเดิม ผู้ใช้กดแล้ว "ไม่มีอะไรเกิดขึ้น" (มีแค่ PID/PL เปลี่ยนแบบมองไม่เห็น)

**resume-on-open (`restoreUi`)** — คืนสภาพ *ลึก* ทุกอย่าง: อาจเปิดแอปมาแล้วอยู่ที่ Brief ขั้น 3 ของโปรเจกต์ X, หรือในตาราง Shot ที่มีช็อตถูกเลือกค้าง, หรือหน้าตัวละครที่ถูกกรองด้วยคำค้นเมื่อวาน — บอกผู้ใช้ด้วย toast ที่หายใน 3 วินาที ไม่มีปุ่ม "ไปหน้าหลัก" · `S.resumedFrom` (L893) ถูกตั้งแต่ไม่ได้ใช้ที่ไหน

