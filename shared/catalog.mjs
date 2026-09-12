// BMKODE STORY catalog — โมเดล เครดิต สไตล์ เสียง และสูตรคำนวณที่ UI กับ bridge ใช้ร่วมกัน
// codename โมเดลยืนยันจาก ref1/ref2 (ค่าที่ส่งไป Flow ต้องตรงเป๊ะ ห้ามเดา)

export const IMAGE_MODEL = "NARWHAL"; // Nano Banana 2 — storyboard + character sheet
export const IMAGE_CREDIT_ESTIMATE = 0; // ภาพ storyboard/character sheet (NARWHAL) ไม่หักเครดิต — ยืนยันจากการใช้งานจริง (เครดิตไม่ลดหลังเจน 4 ภาพ)

// family = ตระกูลที่ผู้ใช้เลือกใน Brief — ตัวเลขวินาที/เครดิตตามหน้าเลือกโมเดลของ Flow (12/9/2569):
//   Veo 3.1 Lite [Lower Priority] 4/6/8 วิ 0 เครดิต · Veo 3.1 Lite 4/6/8 วิ · Veo 3.1 Fast 4/6/8 วิ 10 เครดิต · Veo 3.1 Quality 4/6/8 วิ 100 เครดิต · Omni 1.1 Flash 4/6/8/10 วิ 12 เครดิต (720p)
// `durations` = ที่ Flow ให้เลือกในหน้าเว็บ; `apiSeconds` = ที่ API ของเรารองรับแล้ว (Veo: key ที่ยืนยันมีแต่ 8 วิ → 4/6 วิ ตอนนี้ยังใช้ Omni แทน จนกว่าจะได้ key/ฟิลด์ความยาวจาก HAR)
// Fast/Quality: ยังไม่มี model key ที่ยืนยันจากคำขอจริง → available:false (โชว์ในรายการแต่เลือกไม่ได้)
export const VIDEO_FAMILIES = [
  { id: "veo_free", label: "Veo 3.1 Lite [Lower Priority]", seconds: 8, durations: [4, 6, 8], apiSeconds: [8], credits: 0, model: "veo_3_1_r2v_lite_low_priority", i2v: "veo_3_1_i2v_lite_low_priority", note: "0 เครดิต · คิวช้ากว่า · 4/6/8 วิ", available: true },
  { id: "veo_lite", label: "Veo 3.1 Lite", seconds: 8, durations: [4, 6, 8], apiSeconds: [8], credits: 5, model: "veo_3_1_r2v_lite", i2v: "veo_3_1_i2v_lite", note: "4/6/8 วิ · เครดิตตามที่ Flow แสดง", available: true },
  { id: "veo_fast", label: "Veo 3.1 Fast", seconds: 8, durations: [4, 6, 8], apiSeconds: [], credits: 10, model: "", i2v: "", note: "10 เครดิต/ช็อต · 4/6/8 วิ · รอ model key จาก HAR", available: false },
  { id: "veo_quality", label: "Veo 3.1 Quality", seconds: 8, durations: [4, 6, 8], apiSeconds: [], credits: 100, model: "", i2v: "", note: "100 เครดิต/ช็อต · 4/6/8 วิ · รอ model key จาก HAR", available: false },
  { id: "omni", label: "Omni 1.1 Flash", seconds: 8, durations: [4, 6, 8, 10], apiSeconds: [4, 6, 8, 10], credits: 12, model: "abra_r2v_8s", note: "4/6/8/10 วิ · 7/10/12/15 เครดิต (720p)", available: true },
];
export function familyAvailable(id) { return videoFamily(id).available !== false; }

export const ABRA_MODELS = { 4: "abra_r2v_4s", 6: "abra_r2v_6s", 8: "abra_r2v_8s", 10: "abra_r2v_10s" };
export const ABRA_CREDITS = { 4: 7, 6: 10, 8: 12, 10: 15 };
export const SHOT_SECONDS = [4, 6, 8, 10];

export function videoFamily(id) {
  const f = VIDEO_FAMILIES.find((x) => x.id === id) || VIDEO_FAMILIES[0];
  return f.available === false ? VIDEO_FAMILIES[0] : f; // โมเดลที่ยังไม่มี key → ใช้ตัวฟรีแทน (ไม่ให้ส่งคำขอที่ไม่มี model)
}

// โมเดลจริงที่ช็อตหนึ่งจะใช้ + เครดิต จากตระกูลที่เลือกและความยาวช็อต
// โหมดวิดีโอ: i2v = "Frames to Video" storyboard เป็นเฟรมแรกจริงของคลิป (ต่อเนื่อง/ตรงภาพที่สุด — ค่าเริ่มต้น), r2v = ใช้ storyboard เป็น ingredient (กล้องอิสระกว่า แต่เฟรมแรกไม่ตรง)
export const VIDEO_MODES = [
  { id: "i2v", label: "Frames to Video (I2V)", desc: "storyboard = เฟรมแรกจริงของคลิป — ต่อเนื่องและตรงภาพที่สุด (แนะนำ)" },
  { id: "r2v", label: "Reference to Video (R2V)", desc: "ใช้ storyboard เป็น ingredient — กล้องอิสระกว่า แต่เฟรมแรกอาจไม่ตรง" },
];
export function resolveShotModel(familyId, seconds, mode = "i2v") {
  const sec = SHOT_SECONDS.includes(Number(seconds)) ? Number(seconds) : 8;
  const fam = videoFamily(familyId);
  if (sec !== 8 || fam.id === "omni") return { model: ABRA_MODELS[sec], credits: ABRA_CREDITS[sec], seconds: sec, label: `Omni Flash ${sec}s`, mode: "r2v" };
  if (mode === "i2v" && fam.i2v) return { model: fam.i2v, credits: fam.credits, seconds: 8, label: `${fam.label} 8s · I2V`, mode: "i2v", fallback: fam.model };
  return { model: fam.model, credits: fam.credits, seconds: 8, label: `${fam.label} 8s`, mode: "r2v" };
}

// ตัวเลือกความยาวจริงจากความยาวที่ขอ (วินาที)
export function lengthOptions(targetSeconds, familyId) {
  const t = Math.max(4, Number(targetSeconds) || 8);
  const fam = videoFamily(familyId);
  const eight = Math.max(1, Math.ceil(t / 8));
  const ten = Math.max(1, Math.ceil(t / 10));
  const a = resolveShotModel(fam.id, 8);
  const b = resolveShotModel("omni", 10);
  const out = [
    { id: "8", shots: eight, sec: 8, total: eight * 8, model: a.model, label: a.label, credits: a.credits * eight, note: `${a.label} · ${a.credits === 0 ? "0 เครดิตวิดีโอ" : `${a.credits}/ช็อต = ${a.credits * eight} เครดิต`}` },
    { id: "10", shots: ten, sec: 10, total: ten * 10, model: b.model, label: b.label, credits: b.credits * ten, note: `${b.label} · ${b.credits}/ช็อต = ${b.credits * ten} เครดิต` },
  ];
  return out;
}

export function estimateCredits(shots, familyId) {
  const list = Array.isArray(shots) ? shots : [];
  const images = list.length * IMAGE_CREDIT_ESTIMATE;
  const videos = list.reduce((sum, s) => sum + resolveShotModel(familyId, s.sec).credits, 0);
  // ช็อตที่ไม่ใช่ 8 วิ ต้องใช้ Omni Flash (เสียเครดิต) แม้เลือกตระกูลฟรี — บอกให้ผู้ใช้รู้
  const paidShots = list.filter((s) => resolveShotModel(familyId, s.sec).credits > 0).map((s) => s.n);
  return { images, videos, total: images + videos, shots: list.length, seconds: list.reduce((s, x) => s + (Number(x.sec) || 8), 0), free: images + videos === 0, paidShots };
}

// บทพูด: ~3 คำไทย/วินาที (ref2 ใช้ 2.5–3.5) — เกิน ×3 เตือน, เกิน ×4 บล็อกส่งคิว
export function dialogueLimits(seconds) {
  const sec = Number(seconds) || 8;
  return { warn: sec * 3, block: sec * 4 };
}

export const KINDS = [
  { id: "viral", label: "Viral", icon: "whatshot", color: "pink", desc: "16–60 วิ · TikTok / Shorts" },
  { id: "series", label: "Series", icon: "subscriptions", color: "cyan", desc: "หลายตอน · ตอนละ 1–3 นาที" },
  { id: "film", label: "Film", icon: "theaters", color: "warn", desc: "5–20 นาที · Act › ซีน › ช็อต" },
];

export const PLATFORMS = [
  { id: "tiktok", label: "TikTok", icon: "music_note", aspect: "9:16" },
  { id: "youtube", label: "YouTube", icon: "smart_display", aspect: "16:9" },
];

export const IMAGE_STYLES = ["3D Pixar", "Anime", "Photoreal", "Watercolor", "การ์ตูน 2D", "Cinematic"];
export const TONES = ["น่ารัก", "ตลก", "ดราม่า", "ลึกลับ", "สร้างแรงบันดาลใจ", "สยองขวัญ", "โรแมนติก"];

export const VOICES = ["เสียงหญิง 01", "เสียงหญิง 02", "เสียงหญิง 03", "เสียงชาย 01", "เสียงชาย 02", "เสียงชาย 03"];
// โปรไฟล์เสียงต่อตัวละคร — ต้องระบุเพศชัดทุกช็อต ไม่งั้น Flow สุ่มเพศเสียงต่างกันในแต่ละคลิป
export const VOICE_PROFILES = {
  "เสียงหญิง 01": { gender: "female", desc: "young adult FEMALE voice (20s), bright, natural, friendly" },
  "เสียงหญิง 02": { gender: "female", desc: "adult FEMALE voice (30s), warm, confident, mature" },
  "เสียงหญิง 03": { gender: "female", desc: "soft gentle FEMALE voice, calm and reassuring" },
  "เสียงชาย 01": { gender: "male", desc: "young adult MALE voice (20s), energetic, friendly" },
  "เสียงชาย 02": { gender: "male", desc: "adult MALE voice (30s), warm, confident, mature" },
  "เสียงชาย 03": { gender: "male", desc: "deep calm MALE voice, low pitch, steady" },
};
// รับค่าอิสระจาก Gemini/ผู้ใช้ (เช่น "หญิง", "male", "ชายเสียงทุ้ม") → เพศ + คำบรรยาย; ไม่รู้ = หญิง (ต้องเลือกสักอย่าง ห้ามปล่อยให้สุ่ม)
export function voiceProfile(value, character = {}) {
  const v = String(value || "").trim();
  if (VOICE_PROFILES[v]) return { preset: v, ...VOICE_PROFILES[v] };
  const text = `${v} ${character.name || ""} ${character.look || ""}`.toLowerCase();
  const male = /ชาย|หนุ่ม|ผู้ชาย|พ่อ|ลุง|ปู่|ตา\b|น้า(ชาย)?|male|man\b|boy|guy|father|dad|uncle|grandpa|king|prince|เจ้าชาย|พระ|หลวง/.test(text) && !/หญิง|female|woman|girl/.test(text);
  // โทน: ทุ้ม/ต่ำ → 03, แก่/วัยกลางคน/สุขุม → 02, นุ่ม/อ่อนโยน (หญิง) → 03, นอกนั้น 01
  const deep = /ทุ้ม|ต่ำ|deep|low|bass/.test(text);
  const mature = /แก่|เฒ่า|สูงวัย|วัยกลาง|ลุง|ป้า|ปู่|ย่า|ตา|ยาย|old|elder|mature|adult|senior|grand/.test(text);
  const soft = /นุ่ม|อ่อนโยน|หวาน|soft|gentle|sweet|calm/.test(text);
  const n = male ? (deep ? "03" : mature ? "02" : "01") : (soft ? "03" : mature ? "02" : "01");
  const preset = `${male ? "เสียงชาย" : "เสียงหญิง"} ${n}`;
  return { preset, ...VOICE_PROFILES[preset], inferred: true, raw: v };
}
export function normalizeVoice(value, character = {}) { return voiceProfile(value, character).preset; }

// ---- ชุดคำสั่งสำหรับ Gemini (ฉบับร่างที่กดส่งได้เลย) — กติกา/schema ใช้ร่วมกันทั้ง Brief, ปุ่มด่วน และ planner
export function planSchemaText(sec = 8) {
  return `{ "logline": string, "kind": "viral"|"series"|"film", "characters": [{ "name": string, "look": string (English, detailed), "voice": ${VOICES.map((v) => `"${v}"`).join("|")} }], "locations": [{ "name": string (ชื่อสั้นภาษาไทย), "look": string (English, detailed) }], "structure": [{ "label": string, "shots": [number] }], "shots": [{ "n": number, "sec": ${sec}, "scene": string (ชื่อสถานที่ตรงกับ locations เป๊ะ), "characters": [string], "visual": string (English — the FIRST FRAME only), "visual_th": string (สรุปภาษาไทยสั้น), "motion": string (English — what happens during the shot + camera move), "motion_th": string, "continuity": string (English — what carries over from the previous shot), "dialogue": string (ภาษาไทย), "speaker": string, "sound": string (English ambient sound) }] }`;
}
export const PLAN_RULES = [
  "แต่ละช็อตคือคลิปเดี่ยวที่ AI เจนแยกกัน (Google Flow / Veo) — ผู้ชมต้องเข้าใจเรื่องจากภาพ+บทพูดของช็อตนั้นต่อจากช็อตก่อน: 1 ช็อต = 1 เหตุการณ์/1 การกระทำหลักเท่านั้น ห้ามยัดหลายเหตุการณ์ในช็อตเดียว",
  "visual = สิ่งที่เห็นใน 'เฟรมแรก' ของช็อต (ใครอยู่ตรงไหน ท่าไหน มุมกล้อง แสง) ไม่ใช่สรุปทั้งช็อต — เขียนภาษาอังกฤษละเอียดแบบ prompt ภาพ; motion = การกระทำและการเคลื่อนกล้องที่เกิดขึ้นตลอดช็อตจากเฟรมแรกจนจบ (ภาษาอังกฤษ ระบุจุดจบชัด); continuity = สิ่งที่ต่อจากช็อตก่อน และเฟรมสุดท้ายของช็อตนี้ควรเป็นจุดเริ่มของช็อตถัดไป",
  "เล่าแบบเหตุ→ผลต่อเนื่อง: ช็อตแรก hook ใน 3 วินาที (เห็นตัวละคร+เป้าหมาย/ปัญหาทันที), ช็อตกลาง = ความพยายาม/อุปสรรคทีละขั้น, ช็อตสุดท้าย = payoff/หักมุมที่ตอบ hook — คนดูรู้เรื่องโดยไม่ต้องอ่านคำอธิบาย",
  "บทพูดภาษาไทยเท่านั้น สั้นและเป็นธรรมชาติ ไม่เกิน 3 คำต่อวินาที (8 วิ ≈ 20 คำ) ต่อกันเป็นบทสนทนาข้ามช็อต ระบุ speaker ทุกช็อตที่มีบทพูด (1 คนต่อช็อต) ช็อตที่ภาพเล่าเองได้ให้ dialogue ว่างและใส่ sound แทน",
  "ตัวละครไม่เกิน 3 ตัว ทุกตัวเป็นผู้ใหญ่ สัตว์ หรือตัวการ์ตูน ระบุ look ภาษาอังกฤษละเอียด (สี รูปร่าง ขนาด เสื้อผ้า/ลาย จุดเด่น) ใช้ชื่อเดียวกันเป๊ะทุกช็อต และ voice เลือกจากรายการเท่านั้น (เพศเสียงคงที่)",
  "สถานที่ให้น้อยที่สุด (1–2 แห่ง) ใส่ใน locations พร้อม look ภาษาอังกฤษละเอียด (โครงพื้นที่ พื้น ผนัง เฟอร์นิเจอร์ ของประกอบ สี แสง ช่วงเวลา) และทุกช็อตใช้ scene = ชื่อนั้นตรงตัวเป๊ะ",
  "ห้ามข้อความ ซับไตเติล โลโก้บนภาพ; ห้ามเอฟเฟกต์การ์ตูน (เส้นความเร็ว ตัวอักษรเสียง speed lines); ห้ามตัดต่อหลายมุม/มอนทาจในช็อตเดียว; ห้ามสโลว์โมชั่นหรือย้อนเวลา; กล้องเคลื่อนช้าและชัดเจน (dolly in / pan / follow / static) มุมกล้องเรียบง่าย (eye-level / slight low / slight high)",
  "การกระทำที่มีจุดเริ่ม-จุดจบ (กระโดด ตก วิ่งไปถึง เปิดประตู) ต้องเริ่มและจบภายในช็อตเดียวกัน — เฟรมแรกของทุกช็อตต้องเป็นท่าที่ 'หยุดนิ่งได้จริง' (ยืน นั่ง หมอบ เตรียมกระโดด) ห้ามเป็นท่าค้างกลางอากาศ",
];
function rulesText() { return `กติกา (สำคัญมาก):\n- ${PLAN_RULES.join("\n- ")}`; }
export const QUICK_PROMPTS_DEFAULT = [
  { id: "qp_viral", label: "คิดไอเดียไวรัล", text: "ช่วยคิดไอเดียคลิปไวรัล TikTok 5 ไอเดีย (ตัวละครสัตว์/ตัวการ์ตูน 3D น่ารัก ตลก) แต่ละไอเดียบอก: hook 3 วินาทีแรก, เหตุการณ์หลัก, payoff/หักมุม, และเหตุผลที่คนจะดูจนจบ — ยังไม่ต้องเขียน JSON" },
  { id: "qp_plan4", label: "วางแผน Viral 4 ช็อต", text: `เลือกไอเดียที่ดีที่สุด (หรือไอเดียที่ฉันระบุ) แล้ววางแผนเป็นคลิป Viral TikTok แนวตั้ง 9:16 ยาว 32 วินาที = 4 ช็อต × 8 วินาที สไตล์ภาพ 3D Pixar\n${rulesText()}\nตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(8)}` },
  { id: "qp_series", label: "วางแผนซีรีส์ตอนแรก", text: `วางแผนซีรีส์ตอนที่ 1 สำหรับ YouTube/TikTok ยาว 64 วินาที = 8 ช็อต × 8 วินาที สไตล์ภาพ 3D Pixar โครง 3 องก์ (เปิดตัว → ปัญหา → cliffhanger ท้ายตอนให้อยากดูตอนต่อไป)\n${rulesText()}\nตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(8)}` },
  { id: "qp_clarity", label: "ทำให้ดูรู้เรื่อง", text: "ตรวจแผนล่าสุดทีละช็อตแบบผู้กำกับ: (1) ช็อตนี้มีเหตุการณ์เดียวชัดเจนไหม (2) visual เป็น 'เฟรมแรก' จริงไหม ไม่ใช่สรุปทั้งช็อต (3) motion เล่าการกระทำครบจากต้นจนจบและระบุจุดจบไหม (4) ช็อตถัดไปเริ่มจากจุดที่ช็อตก่อนจบไหม (continuity) (5) บทพูดต่อกันเป็นบทสนทนาและสั้นพอใน 8 วิไหม (6) คนดูที่ไม่รู้เรื่องมาก่อนจะเข้าใจไหม — แก้ทุกจุดที่ไม่ผ่าน (แยกช็อตที่ยัดหลายเหตุการณ์ออก) แล้วตอบเป็น JSON ตาม schema เดิมทั้งแผน" },
  { id: "qp_dialog", label: "ปรับบทพูดให้ต่อกัน", text: "ปรับบทพูดทุกช็อตให้เป็นบทสนทนาต่อเนื่องเหมือนคนคุยกันจริง สั้น กระชับ มีอารมณ์ตามโทนเรื่อง ภาษาไทยเท่านั้น ไม่เกิน 20 คำต่อช็อต ระบุ speaker ให้ถูกคนและสลับคนพูดอย่างเป็นธรรมชาติ แล้วตอบเป็น JSON ตาม schema เดิมทั้งแผน" },
  { id: "qp_json", label: "สรุปเป็น JSON แผนเรื่อง", text: `สรุปแผนเรื่องล่าสุดทั้งหมดเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(8)} — visual/motion/look/continuity/sound เป็นภาษาอังกฤษ, dialogue เป็นภาษาไทย, scene ตรงกับ locations เป๊ะ` },
];

export const PLANNER_QUICK_PROMPTS = [
  { id: "pq_clear", label: "ทำให้ดูรู้เรื่อง", text: "ตรวจแผนทีละช็อตแบบผู้กำกับ: ช็อตละ 1 เหตุการณ์ชัดเจน, visual = เฟรมแรกจริง, motion เล่าการกระทำครบและระบุจุดจบ, ช็อตถัดไปเริ่มจากจุดที่ช็อตก่อนจบ, บทพูดต่อกัน — แก้ทุกจุดที่ไม่ผ่านแล้วตอบเป็น JSON ตาม schema เดิมทั้งแผน" },
  { id: "pq_fun", label: "เพิ่มความตลก", text: "ปรับแผนให้ตลกขึ้น (มุก/ท่าทาง/บทพูด) โดยคงโครงเรื่องและจำนวนช็อต แล้วตอบเป็น JSON ตาม schema เดิม" },
  { id: "pq_short", label: "สั้นลง", text: "ลดจำนวนช็อตลง 1 ช็อตโดยคงเรื่องหลักและ payoff ไว้ แล้วตอบเป็น JSON ตาม schema เดิม" },
  { id: "pq_end", label: "เปลี่ยนตอนจบ", text: "เปลี่ยนตอนจบให้หักมุมกว่าเดิมแต่ยังตอบ hook ของช็อตแรก แล้วตอบเป็น JSON ตาม schema เดิม" },
  { id: "pq_fix", label: "แก้ฉาก #_", text: "แก้เฉพาะช็อตที่ # โดยคงช็อตอื่นไว้ทุกตัวอักษร แล้วตอบเป็น JSON ตาม schema เดิม" },
];

// Brief -> ข้อความแรกที่ส่งให้ Gemini (ผู้ใช้เห็นและแก้ได้ก่อนส่ง)
export function buildBriefPrompt(p) {
  const kind = KINDS.find((k) => k.id === p.kind)?.label || "Viral";
  const platform = PLATFORMS.find((x) => x.id === p.platform)?.label || "TikTok";
  const shots = Number(p.shotCount) || 4;
  const sec = Number(p.shotSeconds) || 8;
  const chars = (p.characters || []).map((c) => `${c.name} (${c.look || "-"}, ${c.voice || "-"})`).join(", ") || "ให้ Gemini เสนอ (ไม่เกิน 3 ตัว)";
  const lim = dialogueLimits(sec);
  return [
    `คุณคือผู้กำกับ+คนเขียนบทคลิปสั้น วางแผนเรื่อง ${kind} สำหรับ ${platform} สัดส่วน ${p.aspect || "9:16"} ความยาว ${shots * sec} วินาที (${shots} ช็อต × ${sec} วินาที) สไตล์ภาพ ${p.imageStyle || "3D Pixar"} โทน ${p.tone || "น่ารัก"} ภาษาพูด: ${language(p.language || "th").speech}`,
    `ตัวละคร: ${chars}`,
    p.world ? `ฉากหลัก/โลก: ${p.world}` : "",
    p.synopsis ? `เรื่องย่อ/ไอเดีย: ${p.synopsis}` : "",
    rulesText(),
    `บทพูดต่อช็อตไม่เกิน ${lim.warn} คำ`,
    `ตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(sec)}`,
  ].filter(Boolean).join("\n");
}

// หา JSON แผนเรื่องในข้อความ Gemini (บล็อก ```json หรือ JSON เปล่า) แล้วตรวจ schema
// ดึง object JSON ที่วงเล็บสมดุลจากทุกจุดที่ขึ้นต้นด้วยคีย์ของแผน (ทนข้อความที่ถูกตัด / มีสองคำตอบต่อกัน / fence ไม่ปิด)
function balancedPlanObjects(src) {
  const out = [];
  const re = /\{\s*"(?:logline|kind|shots|characters|structure)"/g;
  let m;
  while ((m = re.exec(src))) {
    let depth = 0; let inStr = false; let escaped = false;
    for (let i = m.index; i < src.length; i += 1) {
      const ch = src[i];
      if (inStr) { if (escaped) escaped = false; else if (ch === "\\") escaped = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth += 1;
      else if (ch === "}") { depth -= 1; if (depth === 0) { out.push(src.slice(m.index, i + 1)); break; } }
    }
  }
  return out;
}

export function parsePlanFromText(text) {
  const src = String(text || "");
  const candidates = [];
  // 1) ทุกช่วงหลัง ```json (รวม fence ที่ไม่ปิด) 2) object ที่วงเล็บสมดุล 3) { แรก … } สุดท้าย
  const parts = src.split(/```(?:json|JSON)?[ \t]*\r?\n?/);
  for (let i = 1; i < parts.length; i += 1) candidates.push(parts[i]);
  candidates.push(...balancedPlanObjects(src));
  const first = src.indexOf("{");
  const last = src.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(src.slice(first, last + 1));
  // เลือกตัวหลังสุดที่ผ่าน schema = คำตอบล่าสุดของ Gemini ในข้อความนั้น
  let best = null;
  const tryParse = (text) => { try { return JSON.parse(text); } catch { try { return JSON.parse(text.replace(/[\r\n]+/g, " ")); } catch { return null; } } };
  for (const c of candidates) {
    const obj = tryParse(c.trim());
    if (!obj) continue;
    const check = validatePlan(obj);
    if (check.ok) best = check.plan;
  }
  return best ? { ok: true, plan: best } : { ok: false, error: "ไม่พบ JSON แผนเรื่องที่ผ่าน schema" };
}

export function validatePlan(obj) {
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.shots) || obj.shots.length === 0) {
    return { ok: false, error: "ต้องมี shots อย่างน้อย 1 ช็อต" };
  }
  const castNames = Array.isArray(obj.characters) ? obj.characters.map((c) => String(c?.name || "").trim()).filter(Boolean) : [];
  const shots = obj.shots.map((s, i) => {
    const characters = Array.isArray(s.characters) ? s.characters.map(String) : [];
    let dialogue = String(s.dialogue ?? s.dialog ?? "").trim();
    let speaker = String(s.speaker || "").trim();
    // Gemini ชอบเขียน "บอสภพ: บทพูด" — ดึงชื่อออกเป็น speaker (ไม่ให้ชื่อหลุดไปเป็นคำพูด)
    const pref = /^\s*([^:："“”]{1,30}?)\s*[:：]\s*(.+)$/s.exec(dialogue);
    if (pref) {
      const name = pref[1].trim();
      const known = [...characters, ...castNames].find((n) => n === name || n.replace(/\s+/g, "") === name.replace(/\s+/g, ""));
      if (known) { speaker = speaker || known; dialogue = pref[2].trim(); }
    }
    if (dialogue && !speaker) speaker = inferSpeaker(characters.length ? characters : castNames, dialogue);
    return {
      n: i + 1,
      sec: SHOT_SECONDS.includes(Number(s.sec)) ? Number(s.sec) : 8,
      visual: String(s.visual || "").trim(),
      motion: String(s.motion || "").trim(),
      dialogue,
      speaker,
      characters,
      scene: String(s.scene || "").trim(),
      visual_th: String(s.visual_th || "").trim(),
      motion_th: String(s.motion_th || "").trim(),
      continuity: String(s.continuity || "").trim(),
      sound: String(s.sound || "").trim(),
    };
  });
  if (shots.some((s) => !s.visual)) return { ok: false, error: "ทุกช็อตต้องมี visual" };
  const structure = Array.isArray(obj.structure)
    ? obj.structure.map((x) => ({ label: String(x.label || ""), shots: Array.isArray(x.shots) ? x.shots.map(Number) : [] }))
    : [];
  return {
    ok: true,
    plan: {
      logline: String(obj.logline || "").trim(),
      kind: ["viral", "series", "film"].includes(obj.kind) ? obj.kind : "viral",
      characters: Array.isArray(obj.characters) ? obj.characters.map((c) => ({ name: String(c.name || ""), look: String(c.look || ""), voice: normalizeVoice(c.voice, c) })) : [],
      locations: Array.isArray(obj.locations) ? obj.locations.map((l) => ({ name: String(l?.name || "").trim(), look: String(l?.look || "").trim() })).filter((l) => l.name) : [],
      structure,
      shots,
    },
  };
}

// กายวิภาคต้องถูกต้อง — ใส่ทุก prompt (ภาพ/วิดีโอ/character sheet) หลังพบแมว 6 ขาในผลจริง
export const ANATOMY_RULE = "ANATOMY (CRITICAL): every character must have the correct natural number of limbs — an animal has exactly four legs and one tail, a human has exactly two arms, two legs and five fingers per hand. No extra legs, no extra arms, no fused or missing limbs, no duplicated body parts, no extra eyes or tails. Limbs must attach naturally to the body.";
export const ANATOMY_NEGATIVE = "extra limbs, extra legs, six legs, five legs, three arms, extra hands, extra fingers, fused limbs, missing limb, duplicated body parts, two tails, extra eyes, deformed anatomy, mutated";
// ห้ามมีตัวหนังสือบนจอทุกชนิด — Flow ชอบใส่ซับไตเติล/คำบรรยายให้เองเมื่อมีบทพูด
export const NO_TEXT_RULE = "NO ON-SCREEN TEXT (CRITICAL — DO NOT VIOLATE): the frame must contain ZERO written text of any kind — no subtitles, no captions, no closed captions, no transcript of the dialogue, no title, no headline, no lower-third, no name tag, no speech bubble, no sign, no poster text, no label, no number, no letters, no logo, no watermark, no UI element. The spoken dialogue must NEVER be shown as text on screen. Any text already printed on a physical object in the scene must be unreadable/blurred.";
export const NO_TEXT_NEGATIVE = "text, subtitles, subtitle bar, captions, closed captions, transcript, dialogue text, words on screen, letters, typography, title, headline, lower third, name tag, speech bubble, signboard text, poster text, label, number, logo, watermark, UI overlay";

// ล็อกจำนวนตัวละคร — พบว่าตอนเจนวิดีโอ Flow แอบเพิ่มตัวละครที่ไม่ได้ตั้งไว้เข้ามา
export const CAST_NEGATIVE = "extra character, additional person, additional animal, second character of the same design, duplicate character, clone, twin, crowd, bystander, passer-by, background people, silhouette of a person, someone entering the frame, new character appearing, unlisted character";
export function castLock(chars, forVideo = false) {
  const n = chars.length;
  if (!n) return `CAST LOCK (CRITICAL): no people, animals or creatures may appear in this shot other than what SCENE explicitly describes. Do not invent characters.${forVideo ? " Nobody enters the frame during the clip." : ""}`;
  const names = chars.map((c) => c.name).join(", ");
  return [
    `CAST LOCK (CRITICAL — DO NOT VIOLATE): exactly ${n} character${n > 1 ? "s" : ""} in this shot: ${names}. Nobody else.`,
    "No other people, animals, creatures, crowds, bystanders, silhouettes, reflections, posters or duplicates anywhere in the frame or in the background. A character that is not listed must not exist.",
    forVideo ? `The number of characters stays exactly ${n} from the first frame to the last frame — nobody enters, appears, spawns, splits or leaves. Do not add a second copy of any character.` : "",
  ].filter(Boolean).join(" ");
}

export const LANGUAGES = [
  { id: "th", label: "ไทย", name: "Thai", speech: "ภาษาไทย" },
  { id: "en", label: "English", name: "English", speech: "English" },
];
export function language(id) { return LANGUAGES.find((l) => l.id === id) || LANGUAGES[0]; }

// ตัวละครที่ปรากฏในช็อต: ตามที่ระบุ ถ้าไม่ระบุใช้ทุกตัวของโปรเจกต์ (สูงสุด 3) — sheet ของตัวเหล่านี้ถูกแนบเป็น reference
export function shotCharacters(project, shot) {
  const all = (project.characters || []).filter((c) => c?.name);
  const listed = (shot.characters || []).map(String).filter(Boolean);
  const picked = listed.length ? all.filter((c) => listed.includes(c.name)) : all.slice(0, 3);
  return picked.length ? picked : all.slice(0, 3);
}

// prompt สร้าง character sheet (ภาพอ้างอิงตัวตน) — ใช้ทั้งในคลังและใน runner
// ---- สถานที่ (location plate): ภาพฉากอ้างอิง 1 ภาพต่อสถานที่ แนบเป็น reference ให้ storyboard ทุกช็อตที่อยู่ที่เดียวกัน (แก้ปัญหาที่เดียวกันแต่แต่ละคลิปหน้าตาไม่เหมือนกัน)
export function locationKey(scene) {
  return String(scene || "").trim().toLowerCase().replace(/\s+/g, " ").replace(/^(ฉาก|ซีน|scene|location|สถานที่)\s*[:：-]?\s*/i, "").trim();
}
// รวมช็อตตามสถานที่ (scene) + สถานะภาพฉากอ้างอิงที่มีอยู่
export function projectLocations(project) {
  if (!project) return [];
  const plates = new Map((project.locations || []).map((l) => [l.key, l]));
  const groups = new Map();
  for (const s of project.shots || []) {
    const key = locationKey(s.scene);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { key, name: String(s.scene).trim(), shots: [] });
    groups.get(key).shots.push(s.n);
  }
  // สถานที่ที่แผนประกาศไว้แต่ยังไม่มีช็อตอ้าง → โชว์ด้วย (0 ช็อต)
  for (const [key, l] of plates) if (!groups.has(key)) groups.set(key, { key, name: l.name, shots: [] });
  return [...groups.values()].map((g) => ({ ...(plates.get(g.key) || {}), ...g, look: plates.get(g.key)?.look || "" }));
}
export function locationFor(project, shot) {
  const key = locationKey(shot?.scene);
  return key ? (project.locations || []).find((l) => l.key === key) || null : null;
}
// สถานที่ที่จะสร้างภาพฉากอ้างอิง: ค่าเริ่มต้นเฉพาะที่ใช้ ≥ 2 ช็อต ("multi"), "all" = ทุกที่, "off" = ไม่สร้าง
export function locationsNeedingPlates(project, mode = "multi") {
  if (mode === "off") return [];
  return projectLocations(project).filter((g) => g.shots.length >= (mode === "all" ? 1 : 2));
}
export function buildLocationPlatePrompt(loc, project = {}) {
  const style = project.imageStyle || "3D Pixar";
  const styleRule = /photo|cinematic/i.test(style)
    ? `ART STYLE (CRITICAL): ${style} — photorealistic, natural lighting.`
    : `ART STYLE (CRITICAL): ${style} — stylized animation look with clean shapes and soft shading. NOT photorealistic, NOT a real photo. Every scene of this story must share this exact style.`;
  return [
    `Create one ${style} establishing shot (location plate) of this place: ${loc.name}${loc.look ? ` — ${loc.look}` : ""}.`,
    `${project.aspect === "16:9" ? "Horizontal 16:9" : "Vertical 9:16"} wide shot at eye level showing the whole set clearly: layout, walls/ground, floor, furniture, props, colors, materials, light sources and time of day.`,
    styleRule,
    "EMPTY SET (CRITICAL): no people, no animals, no characters, no creatures, no silhouettes, no shadows of anyone — the place only. This image is the ONLY location reference for every shot set here, so every distinctive element must be readable and memorable.",
    NO_TEXT_RULE,
    `NEGATIVE: ${NO_TEXT_NEGATIVE}, person, people, animal, character, creature, silhouette, collage, split screen, blurry, night vision.`,
  ].join("\n");
}
export const LOCATION_NEGATIVE = "different location, changed set, redesigned room, new furniture, moved furniture, different wall color, different floor, different lighting, different time of day, scene change";

export function buildCharacterSheetPrompt(character, project = {}) {
  const style = project.imageStyle || character.style || "3D Pixar";
  const styleRule = /photo|cinematic/i.test(style)
    ? `ART STYLE (CRITICAL): ${style} — photorealistic, natural lighting.`
    : `ART STYLE (CRITICAL): ${style} — stylized animation look with clean shapes and soft shading. NOT photorealistic, NOT a real photo, NOT a realistic animal/human. Every character of this story must share this exact style.`;
  return [
    `Create one identity reference image (character sheet) of this character: ${character.name}${character.look ? ` — ${character.look}` : ""}.`,
    styleRule,
    "Single character only, full body, facing camera, neutral friendly pose, on a plain solid light-gray studio background (no scenery, no props), soft even lighting.",
    "Show the face, hair, eyes, skin/fur color, body proportions, outfit and signature details clearly — this image will be the ONLY identity reference for every later scene, so every distinctive feature must be readable.",
    ANATOMY_RULE,
    NO_TEXT_RULE,
    `NEGATIVE: ${NO_TEXT_NEGATIVE}, ${ANATOMY_NEGATIVE}, extra character.`,
    "If the character is a person they must clearly be an adult. No text, caption, logo, watermark, collage, or additional character.",
  ].filter(Boolean).join("\n");
}

// ใครพูดในช็อตนี้ + เสียงเพศอะไร — ต้องระบุชัดทุกคลิป (แต่ละคลิปเจนแยกกัน Flow ไม่รู้เสียงของคลิปก่อน)
// เดาว่าใครพูดจากบทพูด: "ชื่อ: …" → ชื่อนั้น; ประโยคที่เรียกชื่อ/คุณ+ชื่อ ตัวละครอื่น → คนที่ไม่ถูกเรียก; ไม่งั้นตัวแรก
export function inferSpeaker(names, dialogue) {
  const list = (names || []).map((n) => String(n).trim()).filter(Boolean);
  const text = String(dialogue || "").trim();
  if (!list.length || !text) return list[0] || "";
  if (list.length === 1) return list[0];
  const pref = /^\s*([^:："“”]{1,30}?)\s*[:：]/.exec(text);
  if (pref) { const hit = list.find((n) => n === pref[1].trim()); if (hit) return hit; }
  const head = text.slice(0, 40);
  const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const TITLES = "(?:คุณ|พี่|น้อง|ท่าน|นาย|เจ้า|ลุง|ป้า|น้า|อา|ตา|ยาย|ปู่|ย่า|ครู|หมอ|บอส|เฮีย|เจ๊)";
  // ชื่อเต็ม + ชื่อสั้น (ตัด น้อย/แก่/จิ๋ว… ท้ายชื่อ) เช่น "เต่าแก่" ถูกเรียกว่า "คุณเต่า"
  const variants = (n) => [n, n.replace(/(น้อย|แก่|จิ๋ว|ใหญ่|เล็ก|หนุ่ม|สาว|ตัวโต|ตัวเล็ก)$/u, "").trim()].filter((x, i, a) => x.length >= 2 && a.indexOf(x) === i);
  const addressed = list.filter((n) => variants(n).some((v) => new RegExp("^" + TITLES + "?\\s*" + reEsc(v) + "(?:\\s|[,!?…]|เอ๋ย|จ๋า|ครับ|คะ|ค่ะ|ขา|เอ้ย|$)").test(head) || new RegExp(TITLES + "\\s*" + reEsc(v) + "(?:\\s|[,!?…]|เอ๋ย|จ๋า|ครับ|คะ|ค่ะ|ขา|เอ้ย|$)").test(text)));
  const rest = list.filter((n) => !addressed.includes(n));
  if (addressed.length && rest.length) return rest[0];
  return list[0];
}
export function shotSpeaker(chars, shot) {
  if (!chars.length) return null;
  const want = String(shot.speaker || "").trim();
  const byName = chars.find((c) => c.name === want);
  if (byName) return byName;
  const guess = inferSpeaker(chars.map((c) => c.name), shot.dialogue);
  return chars.find((c) => c.name === guess) || chars[0];
}
export function voiceLine(chars, shot) {
  const speaker = shotSpeaker(chars, shot);
  if (!speaker) return "VOICE: one consistent adult voice for the whole clip.";
  const v = voiceProfile(speaker.voice, speaker);
  const others = chars.filter((c) => c !== speaker).map((c) => c.name);
  const female = v.gender === "female";
  const G = v.gender.toUpperCase();
  const who = female ? "a FEMALE character (she/her) — a girl/woman" : "a MALE character (he/him) — a boy/man";
  const wrong = female ? "a male / masculine / deep man's voice is WRONG" : "a female / feminine / high woman's voice is WRONG";
  const otherGenders = chars.filter((c) => c !== speaker).map((c) => `${c.name} (${voiceProfile(c.voice, c).gender})`);
  return [
    `SPEAKER: ${speaker.name} is ${who}. ${speaker.name} is the ONLY one who talks in this clip.`,
    `VOICE (CRITICAL — DO NOT VIOLATE): ${G} VOICE ONLY — ${v.desc}. The voice must unmistakably sound like a ${female ? "woman" : "man"}; ${wrong} for ${speaker.name}. Lips of ${speaker.name} move in sync; nobody else's mouth moves.`,
    `This exact same ${v.gender} voice is used every time ${speaker.name} speaks in this story; never switch gender, age or tone mid-clip.`,
    others.length ? `${otherGenders.join(", ")} ${others.length > 1 ? "stay" : "stays"} silent in this shot (may react without speaking) — do not use ${others.length > 1 ? "their" : "that character's"} voice.` : "",
    "No narrator, no off-screen voice, no second voice.",
  ].filter(Boolean).join(" ");
}

// prompt จริงที่จะส่งให้ Flow ต่อ 1 ช็อต — ฟังก์ชันเดียวกับที่ runner ใช้ (เห็นอย่างไรส่งอย่างนั้น)
export function buildShotPrompts(project, shot, opts = {}) {
  const style = project.imageStyle || "3D Pixar";
  const loc = locationFor(project, shot);
  // reference ที่แนบให้ภาพ storyboard: sheet ตัวละคร 1..n → ภาพฉาก (ถ้ามี) → เฟรมของช็อตก่อน (ถ้ามี) — runner บอกผ่าน opts ว่าแนบจริงไหม
  const hasPlate = opts.locationPlate !== undefined ? Boolean(opts.locationPlate) : Boolean(loc?.file);
  const hasPrev = Boolean(opts.prevFrame);
  const mode = opts.mode || "i2v";
  const sceneName = String(shot.scene || "").trim();
  const lang = language(project.language || "th");
  const sec = Number(shot.sec) || 8;
  const aspect = project.aspect === "16:9" ? "16:9 horizontal" : "9:16 vertical";
  const chars = shotCharacters(project, shot);
  const speaker = shot.dialogue ? shotSpeaker(chars, shot) : null;
  const gender = (c) => voiceProfile(c.voice, c).gender;
  const pron = (c) => (gender(c) === "female" ? "female, she/her" : "male, he/him");
  const styleLine = /photo|cinematic/i.test(style) ? `${style}, photorealistic, cinematic lighting` : `${style} animation style, clean shapes, soft shading, not photorealistic`;
  let refIdx = chars.length;
  const plateIdx = hasPlate ? ++refIdx : 0;
  const prevIdx = hasPrev ? ++refIdx : 0;
  const castImage = chars.length
    ? `CAST (exactly ${chars.length}, nobody else): ${chars.map((c, i) => `${c.name} (${pron(c)}) = reference image ${i + 1}${c.look ? `: ${c.look}` : ""}`).join("; ")}.`
    : "CAST: no people or animals unless the frame description names them.";
  const castVideo = chars.length
    ? `CAST (exactly ${chars.length}, nobody else): ${chars.map((c) => `${c.name} (${pron(c)})`).join("; ")} — same design as in the first frame for the whole clip.`
    : "CAST: no new people or animals appear.";
  const imagePrompt = [
    `${aspect} storyboard frame, ${styleLine}. This is the FIRST frame of a ${sec}-second shot.`,
    `FRAME: ${shot.visual}`,
    castImage,
    chars.length ? "Match every character to their reference image exactly (face, colors, body, outfit) with natural anatomy (four legs per animal, two arms and two legs per person)." : "",
    sceneName ? (hasPlate
      ? `SETTING: ${sceneName} — reference image ${plateIdx} is this exact location; keep its layout, furniture, props, colors and lighting and change only the camera angle.`
      : `SETTING: ${sceneName}${loc?.look ? ` — ${loc.look}` : ""}.`) : "",
    hasPrev
      ? `CONTINUITY: reference image ${prevIdx} is the previous shot's frame — same time of day, lighting and props; positions follow the story${shot.continuity ? ` (${shot.continuity})` : ""}.`
      : (shot.continuity ? `CONTINUITY: ${shot.continuity}` : ""),
    "One clean cinematic frame: no collage, no split screen, no text, no captions, no logos, no comic effects.",
  ].filter(Boolean).join("\n");
  const others = chars.filter((c) => c !== speaker).map((c) => c.name);
  const audio = shot.dialogue && speaker
    ? `AUDIO: ${speaker.name} speaks ${lang.name} with a ${voiceProfile(speaker.voice, speaker).desc}, lips in sync, saying exactly once: "${shot.dialogue}". ${others.length ? `${others.join(", ")} ${others.length > 1 ? "stay" : "stays"} silent. ` : ""}${shot.sound ? `Ambient sound: ${shot.sound}. ` : ""}No music, no narrator, no other voices, no other language.`
    : `AUDIO: no dialogue, no voice-over, no music${shot.sound ? `; ambient sound only: ${shot.sound}` : "; natural ambient sound only"}.`;
  const videoPrompt = [
    mode === "i2v"
      ? `One continuous ${sec}-second ${aspect} shot, ${styleLine}. The clip starts exactly on the provided first frame and keeps its characters, set and lighting throughout.`
      : `One continuous ${sec}-second ${aspect} shot, ${styleLine}. The reference image is the first frame: keep its characters, set and lighting throughout.`,
    `ACTION: ${shot.motion || shot.visual}`,
    castVideo,
    sceneName ? `SETTING: ${sceneName} — the same place for the whole clip: no cut, no scene change.` : "No cut, no scene change.",
    audio,
    "Natural anatomy and consistent character design throughout. Clean frame with no on-screen text, captions or subtitles, and no comic effects.",
  ].filter(Boolean).join("\n");
  return { imagePrompt, videoPrompt, refs: { plateIdx, prevIdx } };
}
