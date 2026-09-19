// BMKODE STORY catalog — โมเดล เครดิต สไตล์ เสียง และสูตรคำนวณที่ UI กับ bridge ใช้ร่วมกัน
// codename โมเดลยืนยันจาก ref1/ref2 (ค่าที่ส่งไป Flow ต้องตรงเป๊ะ ห้ามเดา)

export const IMAGE_MODEL = "NARWHAL"; // Nano Banana 2 — storyboard + character sheet
export const IMAGE_CREDIT_ESTIMATE = 0; // ภาพ storyboard/character sheet (NARWHAL) ไม่หักเครดิต — ยืนยันจากการใช้งานจริง (เครดิตไม่ลดหลังเจน 4 ภาพ)

// family = ตระกูลที่ผู้ใช้เลือกใน Brief — ตัวเลขวินาที/เครดิตตามหน้าเลือกโมเดลของ Flow (12/9/2569):
//   Veo 3.1 Lite [Lower Priority] 4/6/8 วิ 0 เครดิต · Veo 3.1 Lite 4/6/8 วิ · Veo 3.1 Fast 4/6/8 วิ 10 เครดิต · Veo 3.1 Quality 4/6/8 วิ 100 เครดิต · Omni 1.1 Flash 4/6/8/10 วิ 12 เครดิต (720p)
// `durations` = ที่ Flow ให้เลือกในหน้าเว็บ; `apiSeconds` = ที่ API ของเรารองรับแล้ว (Veo: key ที่ยืนยันมีแต่ 8 วิ → 4/6 วิ ตอนนี้ยังใช้ Omni แทน จนกว่าจะได้ key/ฟิลด์ความยาวจาก HAR)
// Fast/Quality: ยังไม่มี model key ที่ยืนยันจากคำขอจริง → available:false (โชว์ในรายการแต่เลือกไม่ได้)
// veo_free (Lower Priority) = ฟรีล้วน: ทุกช็อตถูกบังคับ 8 วิ (fixedSeconds) เพราะ key ที่มีรองรับแค่ 8 วิ — ความยาวที่ AI วางไว้ยังเก็บใน shot.sec (สลับโมเดลกลับได้)
// hybrid = "สายฟรีแต่อยากได้แบบดี": ช็อต 8 วิ ใช้ Veo ฟรี, ช็อต 4/6/10 วิ ใช้ Omni Flash (เสียเครดิต) ตามความยาวที่ AI วางไว้
export const VIDEO_FAMILIES = [
  { id: "veo_free", label: "Veo 3.1 Lite [Lower Priority]", seconds: 8, fixedSeconds: 8, durations: [8], apiSeconds: [8], credits: 0, model: "veo_3_1_r2v_lite_low_priority", i2v: "veo_3_1_i2v_lite_low_priority", note: "0 เครดิต · คิวช้ากว่า · ทุกช็อต 8 วิ", hint: "แนะนำใช้ Omni Flash เพื่อผลงานที่สมบูรณ์", available: true },
  { id: "hybrid", label: "Omni Flash + Veo 3.1 Lite ฟรี", videoLabel: "Veo 3.1 Lite [Lower Priority]", seconds: 8, durations: [4, 6, 8, 10], apiSeconds: [4, 6, 8, 10], credits: 0, model: "veo_3_1_r2v_lite_low_priority", i2v: "veo_3_1_i2v_lite_low_priority", note: "8 วิ = Veo ฟรี · 4/6/10 วิ = Omni Flash (เสียเครดิต) — สายฟรีแต่อยากได้แบบดี", available: true },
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
  const fam = videoFamily(familyId);
  const planned = SHOT_SECONDS.includes(Number(seconds)) ? Number(seconds) : 8;
  const sec = fam.fixedSeconds || planned;
  const name = fam.videoLabel || fam.label;
  if (sec !== 8 || fam.id === "omni") return { model: ABRA_MODELS[sec], credits: ABRA_CREDITS[sec], seconds: sec, label: `Omni Flash ${sec}s`, mode: "r2v" };
  if (mode === "i2v" && fam.i2v) return { model: fam.i2v, credits: fam.credits, seconds: 8, label: `${name} 8s · I2V`, mode: "i2v", fallback: fam.model };
  return { model: fam.model, credits: fam.credits, seconds: 8, label: `${name} 8s`, mode: "r2v" };
}
// ความยาวจริงของช็อตตามโมเดลที่เลือก (โมเดล fixedSeconds บังคับ 8 แม้แผนวางไว้ 4/6/10 — shot.sec ของแผนยังเก็บไว้ สลับโมเดลกลับได้)
export function shotSeconds(familyId, seconds) { return resolveShotModel(familyId, seconds).seconds; }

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
  return { images, videos, total: images + videos, shots: list.length, seconds: list.reduce((s, x) => s + shotSeconds(familyId, x.sec), 0), free: images + videos === 0, paidShots };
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

// AUTO = ไม่ระบุสไตล์ ให้ตามภาพอ้างอิง · DEFAULT = ค่าเริ่มต้นของ Brief/โปรเจกต์ใหม่ (ผู้ใช้ขอ 3D Animation 16/9/2569)
export const AUTO_IMAGE_STYLE = "อัตโนมัติตามภาพอ้างอิง";
export const DEFAULT_IMAGE_STYLE = "3D Animation";
export const IMAGE_STYLES = [DEFAULT_IMAGE_STYLE, "3D Realistic", "Anime", "การ์ตูน 2D", "Watercolor", "Photoreal", "Cinematic", AUTO_IMAGE_STYLE];
export function imageStyleOf(project = {}, character = {}) {
  const projectStyle = String(project.imageStyle || "").trim();
  if (projectStyle && projectStyle !== AUTO_IMAGE_STYLE) return projectStyle;
  const characterStyle = String(character.style || "").trim();
  if (characterStyle && characterStyle !== AUTO_IMAGE_STYLE) return characterStyle;
  return AUTO_IMAGE_STYLE;
}
// สไตล์ภาพ → คำอธิบายการเรนเดอร์ชุดเดียว ใช้ซ้ำในทุก prompt (sheet / ฉาก / prop / เฟรมแรก / วิดีโอ)
// DGJ-UAN3ZR: เดิมส่ง "3D Animation animation style, clean shapes, soft shading" → ฉาก น้ำ พายุ ประกายไฟ ออกมาเป็นการ์ตูน 2D แบน ๆ
// ซ้อนบนตัวละคร 3D และ look จาก Gemini มีคำว่า "photorealistic" → หน้าคนหลุดเป็นภาพถ่ายในบางช็อต
// → สไตล์ต้องมีอันเดียว ประกาศเหมือนกันทุก prompt และครอบคลุม "เอฟเฟกต์" ด้วย (fx) ไม่ใช่แค่ตัวละคร
// สไตล์ที่ผู้ใช้เพิ่มเอง (settings.customStyles = [{ name, render }]) — ลงทะเบียนให้ styleSpec รู้จักทั้งฝั่ง bridge (ตอนโหลด/แก้ตั้งค่า) และ UI (ทุก ui.state)
// render = คำอธิบายการเรนเดอร์ภาษาอังกฤษที่ผู้ใช้พิมพ์เอง (ว่างได้ → เดาจากชื่อด้วยกติกาด้านล่าง) · ลบได้เสมอ ช่อง "เพิ่มตัวเลือกอื่น…" ในหน้าตาราง Shot
const customStyles = new Map();
export function registerCustomStyles(list) {
  customStyles.clear();
  for (const c of Array.isArray(list) ? list : []) { const name = String(c?.name || "").trim(); if (name) customStyles.set(name, String(c.render || "").trim()); }
}
export function customStyleNames() { return [...customStyles.keys()]; }
export function allImageStyles() { return [...IMAGE_STYLES, ...customStyleNames().filter((n) => !IMAGE_STYLES.includes(n))]; }
export function styleSpec(style) {
  const s = String(style || "").trim();
  const t = s.toLowerCase();
  const custom = customStyles.get(s);
  if (custom) return { name: s, render: `${s} — ${custom.replace(/[.。]+$/, "")}`, fx: "rendered in that same style as the characters", custom: true };
  if (!s || s === AUTO_IMAGE_STYLE) return { name: AUTO_IMAGE_STYLE, render: "the exact rendering style of the reference images (same medium, same shading and line treatment as the character sheets)", fx: "rendered in that same medium as the characters" };
  if (/3d/.test(t) && /realistic|real|unreal|hyper/.test(t)) return { name: s, render: `${s} — hyper-detailed realistic 3D CGI (Unreal Engine cinematic): lifelike proportions, realistic skin, cloth and material textures, physically based lighting and shallow depth of field, still a rendered 3D image — not live-action footage, not flat 2D`, fx: "physically simulated 3D effects with volume, lighting and reflections — never flat 2D cartoon shapes, outlines or cel-shaded splashes" };
  if (/3d|pixar|cgi|dreamworks|render/.test(t)) return { name: s, render: `${s} — a fully rendered 3D CGI feature-animation look (Pixar / DreamWorks): modeled 3D characters, sets and props with physically based lighting, soft global illumination, subsurface skin and shallow depth of field; not a photograph, not flat 2D`, fx: "physically simulated 3D effects with volume, lighting and reflections — never flat 2D cartoon shapes, outlines or cel-shaded splashes" };
  if (/anime|อนิเมะ/.test(t)) return { name: s, render: `${s} — 2D Japanese anime: hand-drawn cel-shaded characters with clean line art and flat colors on painted backgrounds; not 3D, not a photograph`, fx: "drawn in the same cel-shaded 2D anime style" };
  if (/2d|cartoon|การ์ตูน|flat|vector/.test(t)) return { name: s, render: `${s} — flat 2D cartoon illustration: bold clean outlines, flat colors, simple shapes; not 3D, not a photograph`, fx: "drawn as flat 2D cartoon shapes in the same style" };
  if (/watercolor|watercolour|สีน้ำ|paint/.test(t)) return { name: s, render: `${s} — hand-painted watercolor illustration: soft edges, visible washes and paper texture; not 3D, not a photograph`, fx: "painted in the same watercolor style" };
  if (/photo|cinematic|realistic|live/.test(t)) return { name: s, render: `${s} — photorealistic live-action cinematography: real materials, natural lighting, shallow depth of field`, fx: "physically real, as filmed on a real set" };
  return { name: s, render: `${s} — one consistent stylized animation look`, fx: "rendered in that same style" };
}
export function styleLine(style) {
  const sp = styleSpec(style);
  return `STYLE (one look for everything): ${sp.render}. Characters, set, props and every effect (water, soap, dust, smoke, sparks, magic glow) share this single style — nothing in the frame is in a different medium.`;
}
// ฉบับสั้นสำหรับ storyboard/วิดีโอ (ประหยัดที่ให้ล็อกสำคัญอยู่ต้น ๆ) — sheet/ฉาก/prop ยังใช้ styleLine เต็ม
export function styleLineShort(style) {
  const sp = styleSpec(style);
  return `STYLE (one look for everything): ${sp.render} — characters, set, props and effects all in this one style.`;
}
// ตัดคำสไตล์และคำว่า "ตัวหนังสือ/รูน" ออกจาก look ที่ Gemini เขียน — สไตล์มาจากโปรเจกต์เท่านั้น
// และรูน/อักษรบน prop (DGJ: "glowing runes carved along the shaft") ถูก Veo พิมพ์เป็นตัวหนังสือจริงบนด้ามไม้กวาดทุกช็อต
const STYLE_WORDS = /\b(?:photo-?realistic(?:ally)?|hyper-?realistic|realistic|photographic|live-?action|3d|2d|cgi|cel-?shaded|anime|cartoon(?:ish)?|pixar(?:-style)?|dreamworks|disney(?:-style)?|watercolou?r|stylized|illustrated|hand-?drawn|rendered)\b/gi;
const LETTERING = /\b(?:(?:glowing|enchanted|carved|engraved|painted|faint|ancient|magical|tiny|small|golden)\s+)*(?:runes?|glyphs?|inscriptions?|letterings?|lettered|writing|text|letters|symbols?|hieroglyphs?|sigils?)\b[^,.;]*/gi;
export function stripStyleWords(text) {
  return String(text || "").replace(STYLE_WORDS, "").replace(/\s{2,}/g, " ").replace(/\s+([,.;])/g, "$1").replace(/([,;])\s*(?=[,.;])/g, "").trim();
}
export function sanitizeLook(text) {
  return stripStyleWords(String(text || "").replace(LETTERING, ""))
    .replace(/\s+(?:and|with|of|featuring)\s*(?=[,.;]|$)/g, "")
    .replace(/([,;])\s*(?=[,.;])/g, "")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .trim();
}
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
export function planSchemaText(sec = null, languageId = "th") {
  const dialogueLanguage = languageId === "en" ? "English only" : "ภาษาไทยเท่านั้น";
  const seconds = Number(sec) > 0 ? String(Number(sec)) : '4|6|8|10 (เลือกต่อช็อตตามจังหวะเรื่อง; ผลรวมต้องตรงความยาวที่ผู้ใช้ขอ)';
  return `{ "logline": string, "kind": "viral"|"series"|"film", "characters": [{ "name": string, "look": string (English, detailed), "size": string (REQUIRED, never empty — English: real-world height/length in cm and how big it is next to the other characters and everyday objects), "palette": string (REQUIRED — English: every visible part → ONE exact color with a hex code), "voice": ${VOICES.map((v) => `"${v}"`).join("|")} }], "locations": [{ "name": string (ชื่อสั้นภาษาไทย), "look": string (English, detailed) }], "props": [{ "name": string (ชื่อสั้นภาษาไทย), "look": string (English, detailed: exact structure, tiers, parts, materials), "palette": string (English — every part → one exact color + hex), "size": string (English — real-world dimensions in cm), "scene": string (locations.name ที่ของชิ้นนี้อยู่) }], "structure": [{ "label": string, "shots": [number] }], "shots": [{ "n": number, "sec": ${seconds}, "scene": string (ชื่อสถานที่ตรงกับ locations เป๊ะ), "characters": [string], "props": [string] (ชื่อ props ที่เห็น/ใช้ในช็อตนี้ ตรงกับ props.name เป๊ะ), "framing": "wide"|"medium"|"close", "visual": string (English — the FIRST FRAME only), "visual_th": string (สรุปภาษาไทยสั้น), "motion": string (English — ONE primary action with a definite end + camera move), "motion_th": string, "continuity": string (English — characters, props, liquid/effect quantity and emotion carried over), "start": string (English — exact blocking, prop state, liquid/effect state and facial emotion at first frame), "end": string (English — exact blocking, prop state, liquid/effect state and facial emotion at last frame; next shot starts exactly here), "dialogue": string (${dialogueLanguage}), "speaker": string (must be empty when dialogue is empty), "sound": string (English ambient sound) }] }`;
}
export const PLAN_RULES = [
  "แต่ละช็อตคือคลิปเดี่ยวที่ AI เจนแยกกัน (Google Flow / Veo) — ผู้ชมต้องเข้าใจเรื่องจากภาพ+บทพูดของช็อตนั้นต่อจากช็อตก่อน: 1 ช็อต = 1 เหตุการณ์/1 การกระทำหลักเท่านั้น ห้ามยัดหลายเหตุการณ์ในช็อตเดียว",
  "visual = สิ่งที่เห็นใน 'เฟรมแรก' ของช็อต (ใครอยู่ตรงไหน ท่าไหน มุมกล้อง แสง) ไม่ใช่สรุปทั้งช็อต — เขียนภาษาอังกฤษละเอียดแบบ prompt ภาพ; motion = การกระทำและการเคลื่อนกล้องที่เกิดขึ้นตลอดช็อตจากเฟรมแรกจนจบ (ภาษาอังกฤษ ระบุจุดจบชัด); continuity = สิ่งที่ต่อจากช็อตก่อน และเฟรมสุดท้ายของช็อตนี้ควรเป็นจุดเริ่มของช็อตถัดไป",
  "เล่าแบบเหตุ→ผลต่อเนื่อง: ช็อตแรก hook ใน 3 วินาที (เห็นตัวละคร+เป้าหมาย/ปัญหาทันที), ช็อตกลาง = ความพยายาม/อุปสรรคทีละขั้น, ช็อตสุดท้าย = payoff/หักมุมที่ตอบ hook — คนดูรู้เรื่องโดยไม่ต้องอ่านคำอธิบาย",
  "บทพูดต้องใช้ภาษาพูดที่ระบุไว้ในโจทย์เท่านั้น สั้นและเป็นธรรมชาติ ไม่เกิน 3 คำต่อวินาที (8 วิ ≈ 20 คำ) ต่อกันเป็นบทสนทนาข้ามช็อต ระบุ speaker ทุกช็อตที่มีบทพูด (1 คนต่อช็อต); ถ้า dialogue ว่าง speaker ต้องว่าง และช็อตที่ภาพเล่าเองได้ให้ใส่ sound แทน",
  "ตัวละครไม่เกิน 3 ตัว ทุกตัวเป็นผู้ใหญ่ สัตว์ หรือตัวการ์ตูน ระบุ look ภาษาอังกฤษละเอียด (รูปร่าง วัสดุ เสื้อผ้า/ลาย จุดเด่น), palette = สีของทุกส่วนที่มองเห็นแบบเจาะจง 1 ส่วน = 1 สี พร้อมรหัส hex (ห้ามใช้คำกว้าง ๆ เช่น 'light', 'pastel', 'metallic' ลอย ๆ — ต้องเป็น 'matte pure white #F4F4F4') และ size = ขนาดจริงเป็น cm พร้อมเทียบกับตัวละครอื่นและของในฉาก (เช่น '35 cm tall cat, roughly the same height as the robot vacuum is wide, its head reaches a chair seat') ใช้ชื่อเดียวกันเป๊ะทุกช็อต และ voice เลือกจากรายการเท่านั้น (เพศเสียงคงที่)",
  "ตัวละครทุกตัวคงรูปร่าง ขนาด สายพันธุ์ และเสื้อผ้าเดิมตลอดทั้งเรื่อง — ห้ามแปลงร่าง โต/หด กลายเป็นสิ่งอื่น หรือเปลี่ยนดีไซน์ (ถ้าต้องดูใหญ่ขึ้นให้ใช้มุมกล้องใกล้ขึ้นแทน) และในแต่ละช็อตต้องมีเฉพาะตัวละครที่อยู่ใน characters ของช็อตนั้น: ห้ามให้คน สัตว์ หรือสิ่งมีชีวิตอื่นที่ไม่ได้ประกาศไว้โผล่มาแม้ในฉากหลัง ถ้าเรื่องต้องการตัวใหม่ให้ประกาศใน characters ก่อน และสิ่งของที่ขยับ (รูปปั้น ตุ๊กตา เครื่องใช้) ต้องบรรยายว่าเป็นสิ่งของ ไม่ใช่สิ่งมีชีวิต",
  "สถานที่ให้น้อยที่สุด (1–2 แห่ง) ใส่ใน locations พร้อม look ภาษาอังกฤษละเอียด (โครงพื้นที่ พื้น ผนัง เฟอร์นิเจอร์ ของประกอบ สี แสง ช่วงเวลา) และทุกช็อตใช้ scene = ชื่อนั้นตรงตัวเป๊ะ",
  "ห้ามข้อความ ซับไตเติล โลโก้บนภาพ; ห้ามเอฟเฟกต์การ์ตูน (เส้นความเร็ว ตัวอักษรเสียง speed lines); ห้ามตัดต่อหลายมุม/มอนทาจในช็อตเดียว; ห้ามสโลว์โมชั่นหรือย้อนเวลา; กล้องเคลื่อนช้าและชัดเจน (dolly in / pan / follow / static) มุมกล้องเรียบง่าย (eye-level / slight low / slight high)",
  "props = ของชิ้นใหญ่ทุกชิ้นที่ตัวละครยืน/ปีน/จับ/พิง (ถาดผลไม้ ตู้เย็น โต๊ะ กล่อง) ต้องประกาศใน props พร้อม look ที่ระบุโครงสร้างชัด (กี่ชั้น ส่วนประกอบ วัสดุ) + palette + size — เพราะระบบจะสร้าง 'ภาพอ้างอิงของชิ้นนั้น' แนบทุกช็อต; ทุกช็อตระบุ props ที่เห็น และ visual ห้ามอ้างถึงของที่ไม่อยู่ใน props (ของเล็กประกอบฉากไม่นับ); ตัวละครอยู่ได้เฉพาะบน/ใน props หรือพื้น/พื้นผิวของ locations ที่ประกาศไว้",
  "framing = ขนาดช็อตต้องสอดคล้องกับขนาดตัวละคร: ตัวละครเล็กกว่า 30 cm ห้ามใช้ wide (มองไม่เห็น โมเดลจะขยายตัวละครแทน) ให้ใช้ medium/close และให้ฉากเป็นพื้นหลังเบลอ; wide ใช้ได้เฉพาะช็อตเปิดเรื่องที่ตัวละครขนาดคน/สัตว์ใหญ่",
  "look ของตัวละครต้องเป็นรูปธรรมนับได้: จำนวนแขน-ขา รูปทรง ปลายมือ (เช่น 'two thin green vine arms ending in three-leaf hands, two short vine legs') ห้ามคำลอย ๆ อย่าง 'made of vines' และต้องมีหน้า (ตา 2 ข้าง + ปาก) ที่มองเห็นได้ทุกมุม",
  "ห้ามตัวเลข ตัวอักษร นาฬิกานับถอยหลัง จอแสดงผล โฮโลแกรมข้อความ ป้าย ทุกรูปแบบในภาพ (Veo จะพิมพ์ผิดและกติกา NO TEXT ห้าม) — สื่อสัญญาณด้วยแสงกะพริบ สี เสียง หรือท่าทางแทน",
  "ตำแหน่ง (blocking) ต้องต่อเนื่องเป๊ะ: ทุกช็อตระบุ start = ทุกตัวละครอยู่ตรงไหนในเฟรมแรก และ end = อยู่ตรงไหนในเฟรมสุดท้าย โดยอ้างจุดคงที่ของฉาก (ในตู้เย็น/นอกตู้เย็น ชั้นที่เท่าไร ซ้าย/ขวาของโต๊ะ ห่างกี่เมตร หันหน้าไปทางไหน) — start ของช็อต n ต้องเท่ากับ end ของช็อต n-1 คำต่อคำสำหรับตัวละครเดิม; ตัวละครย้ายจากที่ A ไป B ได้ก็ต่อเมื่อมีช็อตที่ motion แสดงการย้ายนั้น (ห้ามอยู่นอกในช็อตหนึ่งแล้วไปอยู่ในในช็อตถัดไปโดยไม่เห็นตอนเข้าไป) และของชิ้นใหญ่ที่ตัวละครใช้ (ตู้เย็น โต๊ะ ประตู) ต้องบรรยายโครงสร้างให้ตรงกับ locations.look ทุกช็อต",
  "เขียนให้กระชับเพราะคำตอบยาวเกิน ~8,000 ตัวอักษรจะถูกตัดกลางทาง: visual ≤ 45 คำอังกฤษ, motion ≤ 40 คำ, start/end ≤ 25 คำ, visual_th/motion_th ≤ 12 คำไทย, ไม่ต้องใส่ชื่อสไตล์ (เช่น '3D Pixar') ซ้ำในทุกช็อต, ไม่มีช่องว่าง/ขึ้นบรรทัดเกินจำเป็นใน JSON",
  "การกระทำที่มีจุดเริ่ม-จุดจบ (กระโดด ตก วิ่งไปถึง เปิดประตู) ต้องเริ่มและจบภายในช็อตเดียวกัน — เฟรมแรกของทุกช็อตต้องเป็นท่าที่ 'หยุดนิ่งได้จริง' (ยืน นั่ง หมอบ เตรียมกระโดด) ห้ามเป็นท่าค้างกลางอากาศ",
  "ของเหลว ควัน ฝุ่น ไฟ เศษวัตถุ และเอฟเฟกต์ต้องมีปริมาณ แหล่งกำเนิด ทิศทาง และสภาพที่ชัดเจนใน start/end; ห้ามลอย หาย เพิ่มปริมาณ หรือกระจายเองระหว่างช็อต และช็อตถัดไปต้องรับสภาพต่อจาก end เดิม",
  "อารมณ์ต้องมีเหตุและค่อยเปลี่ยนผ่าน: ระบุสีหน้า/สายตา/ท่าทางใน start และ end ของแต่ละช็อต ห้ามเปลี่ยนอารมณ์ฉับพลันโดยไม่มีเหตุการณ์รองรับ",
  "ห้ามใส่คำระบุสไตล์ภาพใน look/visual/motion (photorealistic, realistic, 3D, 2D, anime, cartoon, Pixar, watercolor ฯลฯ) — สไตล์มาจากการตั้งค่าโปรเจกต์และภาพอ้างอิงเท่านั้น ระบบใส่ให้เองทุก prompt; look บรรยายเฉพาะรูปร่าง วัสดุ สี เสื้อผ้า และเอฟเฟกต์ (น้ำ ควัน ประกายไฟ เวทมนตร์) จะถูกเรนเดอร์ในสไตล์เดียวกับตัวละคร",
  "ห้ามมีอักษร รูน สัญลักษณ์ คำจารึก หรือลวดลายที่อ่านได้บนตัวละคร เสื้อผ้า และ props (Veo จะพิมพ์เป็นตัวหนังสือจริงบนของชิ้นนั้นทุกช็อต) — ถ้าต้องการให้ดูมีเวทมนตร์ใช้แสงเรือง สี หรือรูปทรงแทน",
  "ตัวละครทุกตัวที่อยู่ในเฟรมของช็อต (ตาม visual/start/end) ต้องอยู่ใน characters ของช็อตนั้น; ตัวที่ไม่อยู่ให้เขียนใน start/end ว่า 'ชื่อ: not in frame' — และตัวละครห้ามหลุดออกนอกเฟรมกลางช็อต เว้นแต่ motion ระบุการออกจากเฟรมนั้นเป็นการกระทำหลัก",
  "ฟิสิกส์ต้องเป็นไปได้จริงตามขนาดตัวละคร: แมว 30 cm เปิดประตูตู้เย็นได้แค่แง้ม ไม่ใช่เปิดสุด, ตัวเล็กยกของหนักไม่ได้, ไม่มีการทะลุประตู/ผนัง/เฟอร์นิเจอร์, ไม่ลอย — ระบุระยะการเคลื่อนไหวเป็นตัวเลขใน motion/end (เช่น 'door opens 5 cm and stops') และการกระทำที่ต้องออกแรงมากให้ทำแบบเล็ก ๆ ช้า ๆ ไม่ใช่ท่าดราม่า",
  "ตัวละครต้องเป็นสิ่งมีชีวิต/ตัวการ์ตูนเต็มตัว — ห้ามใช้ส่วนของร่างกาย (มือ แขน เท้า) เป็นตัวละคร; ถ้าเรื่องต้องมีคนมายุ่งกับตัวละครหลัก ให้ประกาศคนนั้นเป็นตัวละครเต็มตัวใน characters (มี look/size/palette) หรือเล่าผ่านเสียง/เงา/ประตูแทน",
  "ของทุกชิ้นที่ตัวละครถือ หยิบ กิน หรือที่โผล่ในภาพ (กล่องอาหาร ขวด ของในตู้เย็น/ตู้/ลิ้นชัก) ต้องประกาศใน props และระบุใน shots[].props ของทุกช็อตที่เห็น — ของที่อยู่ในตู้/ลิ้นชักที่เปิดต้องบรรยายใน visual/start ว่ามีอะไรบ้าง (หรือระบุว่าว่างเปล่า) ไม่งั้นโมเดลจะเสกของเต็มตู้",
];
function rulesText() { return `กติกา (สำคัญมาก):\n- ${PLAN_RULES.join("\n- ")}`; }
export const QUICK_PROMPTS_DEFAULT = [
  { id: "qp_viral", label: "คิดไอเดียไวรัล", text: "ช่วยคิดไอเดียคลิปไวรัล TikTok 5 ไอเดีย โดยยังไม่กำหนดสไตล์ภาพเอง (ใช้ตัวละคร/ภาพอ้างอิงและสไตล์ที่ผู้ใช้เลือก) แต่ละไอเดียบอก: hook 3 วินาทีแรก, เหตุการณ์หลัก, payoff/หักมุม, และเหตุผลที่คนจะดูจนจบ — ยังไม่ต้องเขียน JSON" },
  { id: "qp_plan4", label: "วางแผน Viral 4 ช็อต", text: `เลือกไอเดียที่ดีที่สุด (หรือไอเดียที่ฉันระบุ) แล้ววางแผนเป็นคลิป Viral TikTok แนวตั้ง 9:16 ยาว 32 วินาที = 4 ช็อต × 8 วินาที ใช้สไตล์จากภาพอ้างอิงหรือที่ผู้ใช้ระบุ ห้ามกำหนดสไตล์อื่นเอง\n${rulesText()}\nตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(8)}` },
  { id: "qp_series", label: "วางแผนซีรีส์ตอนแรก", text: `วางแผนซีรีส์ตอนที่ 1 สำหรับ YouTube/TikTok ยาว 64 วินาที = 8 ช็อต × 8 วินาที ใช้สไตล์จากภาพอ้างอิงหรือที่ผู้ใช้ระบุ ห้ามกำหนดสไตล์อื่นเอง โครง 3 องก์ (เปิดตัว → ปัญหา → cliffhanger ท้ายตอนให้อยากดูตอนต่อไป)\n${rulesText()}\nตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(8)}` },
  { id: "qp_clarity", label: "ทำให้ดูรู้เรื่อง", text: `ตรวจแผนล่าสุดทีละช็อตแบบผู้กำกับ: (1) ช็อตนี้มีเหตุการณ์เดียวชัดเจนไหม (2) visual เป็น 'เฟรมแรก' จริงไหม ไม่ใช่สรุปทั้งช็อต (3) motion เล่าการกระทำครบจากต้นจนจบและระบุจุดจบไหม (4) ช็อตถัดไปเริ่มจากจุดที่ช็อตก่อนจบไหม (continuity) (5) บทพูดต่อกันเป็นบทสนทนาและสั้นพอใน 8 วิไหม (6) คนดูที่ไม่รู้เรื่องมาก่อนจะเข้าใจไหม (7) ทุกตัวละครมี size ขนาดจริงและ palette สีทุกส่วนพร้อม hex ชัดเจน คงรูปร่าง/ขนาด/สีเดิมทุกช็อต และไม่มีคน สัตว์ หรือสิ่งมีชีวิตที่ไม่ได้อยู่ใน characters โผล่มาไหม (8) start ของทุกช็อตเท่ากับ end ของช็อตก่อนไหม และการย้ายที่ทุกครั้ง (เข้า/ออก ขึ้น/ลง) มีช็อตที่แสดงการย้ายไหม (9) ของทุกชิ้นที่ตัวละครยืน/ปีน/จับอยู่ใน props พร้อม look/palette/size ไหม ทุกช็อตระบุ props และ framing ที่เหมาะกับขนาดตัวละครไหม และไม่มีตัวเลข/จอ/ข้อความในภาพไหม — แก้ทุกจุดที่ไม่ผ่าน (แยกช็อตที่ยัดหลายเหตุการณ์ออก) แล้วตอบเป็น JSON ทั้งแผนในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema นี้ให้ครบทุกฟิลด์ (เติม size/palette ของตัวละคร, props, start/end/framing ของทุกช็อต ถ้าแผนเดิมยังไม่มี): ${planSchemaText(8)}` },
  { id: "qp_dialog", label: "ปรับบทพูดให้ต่อกัน", text: "ปรับบทพูดทุกช็อตให้เป็นบทสนทนาต่อเนื่องเหมือนคนคุยกันจริง สั้น กระชับ มีอารมณ์ตามโทนเรื่อง ภาษาไทยเท่านั้น จำกัดไม่เกิน 3 คำต่อวินาทีตาม sec ของแต่ละช็อต ระบุ speaker ให้ถูกคนและสลับคนพูดอย่างเป็นธรรมชาติ คงจำนวนช็อตและ sec เดิม แล้วตอบเป็น JSON ตาม schema เดิมทั้งแผน" },
  { id: "qp_json", label: "สรุปเป็น JSON แผนเรื่อง", text: `สรุปเฉพาะแผนเรื่องฉบับล่าสุดที่ผู้ใช้ยืนยันเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น รักษาจำนวนช็อตและความยาวรวมตามที่ผู้ใช้ขอทุกประการ ไม่ว่าจะเป็นคลิปสั้นหรือยาว; ถ้าผู้ใช้ระบุเป็นนาทีให้คำนวณจำนวนช็อตที่พอดี ห้ามลดหรือบังคับเป็น 4, 8 หรือ 15 ช็อตเอง ใช้ 4/6/8/10 วินาทีต่อช็อตตามจังหวะและให้ผลรวมตรงเป้าหมาย (หากหารไม่ลงตัวให้แจ้งด้วย JSON ที่ใกล้ที่สุดโดยไม่ตัดเนื้อเรื่อง) ใช้ตัวละคร ฉาก และสไตล์จากภาพอ้างอิง/คลังที่ผู้ใช้เลือก ห้ามเปลี่ยนดีไซน์หรือกำหนด Pixar เอง ตรวจความต่อเนื่องแบบ match cut: start ของช็อตถัดไปต้องรับตำแหน่ง prop ของเหลว/เอฟเฟกต์ และอารมณ์จาก end ก่อนหน้าโดยไม่มีการวาร์ปหรือรีเซ็ต ตาม schema: ${planSchemaText(null)} — visual/motion/look/continuity/sound เป็นภาษาอังกฤษ, dialogue เป็นภาษาไทย, scene ตรงกับ locations เป๊ะ\n${rulesText()}` },
];

export const PLANNER_QUICK_PROMPTS = [
  { id: "pq_clear", label: "ทำให้ดูรู้เรื่อง", text: `ตรวจแผนทีละช็อตแบบผู้กำกับ: ช็อตละ 1 เหตุการณ์ชัดเจน, visual = เฟรมแรกจริง, motion เล่าการกระทำครบและระบุจุดจบ, ช็อตถัดไปเริ่มจากจุดที่ช็อตก่อนจบ, บทพูดต่อกัน, ทุกตัวละครมี size ขนาดจริง + palette สีทุกส่วนพร้อม hex และคงรูปร่าง/ขนาด/สีเดิมทุกช็อต, ไม่มีตัวละครที่ไม่ได้ประกาศโผล่มา, start ของทุกช็อต = end ของช็อตก่อน (ไม่มีการวาร์ปเข้า/ออก ขึ้น/ลง โดยไม่เห็นตอนย้าย), ของที่ตัวละครใช้ทุกชิ้นอยู่ใน props + ทุกช็อตมี props/framing, ไม่มีตัวเลข/จอ/ข้อความในภาพ — แก้ทุกจุดที่ไม่ผ่านแล้วตอบเป็น JSON ทั้งแผนในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema นี้ให้ครบทุกฟิลด์ (เติม size/palette, props, start/end/framing ถ้าแผนเดิมยังไม่มี): ${planSchemaText(8)}` },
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
  const chars = (p.characters || []).map((c) => `${c.name} (${c.look || "-"}${c.size ? `, size: ${c.size}` : ""}${c.palette ? `, colors: ${c.palette}` : ""}, ${c.voice || "-"})`).join(", ") || "ให้ Gemini เสนอ (ไม่เกิน 3 ตัว)";
  const locations = (p.locations || []).filter((l) => l?.name).map((l) => `${l.name}${l.look ? ` (${l.look})` : ""}`).join(", ");
  const lim = dialogueLimits(sec);
  return [
    `คุณคือผู้กำกับ แอนิเมเตอร์ และคนเขียนบท วางแผนเรื่อง ${kind} สำหรับ ${platform} สัดส่วน ${p.aspect || "9:16"} ความยาว ${shots * sec} วินาที (${shots} ช็อต × ${sec} วินาที) สไตล์ภาพ ${imageStyleOf(p)} โทน ${p.tone || "น่ารัก"} ภาษาพูด: ${language(p.language || "th").speech}`,
    `ตัวละคร: ${chars}`,
    locations ? `ฉากจากคลังที่ล็อกไว้ (ใช้ชื่อและดีไซน์นี้ ห้ามออกแบบใหม่): ${locations}` : "",
    p.world ? `ฉากหลัก/โลก: ${p.world}` : "",
    p.synopsis ? `เรื่องย่อ/ไอเดีย: ${p.synopsis}` : "",
    rulesText(),
    `บทพูดต่อช็อตไม่เกิน ${lim.warn} คำ`,
    `ยืนยันอีกครั้ง: dialogue ทุกช็อตต้องใช้ ${language(p.language || "th").speech} เท่านั้น ห้ามสลับภาษา`,
    `ตอบเป็น JSON ในบล็อกโค้ดเดียว ห้ามมีข้อความอื่น ตาม schema: ${planSchemaText(sec, p.language || "th")}`,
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

// ---- แผนที่ถูกตัดกลางทาง: Gemini เว็บหยุดเจนกลางคันแล้วสลับเป็นข้อความ "เกินความสามารถ" (เห็นใน gemini-debug: candidate ใหม่ 64 ตัวอักษรแทนที่ JSON 8270 ตัวอักษร)
// → เก็บส่วนหัว + ช็อตที่ครบแล้วไว้ แล้วขอ "ช็อตที่เหลือ" ต่อเป็น JSON ย่อย {shots:[…]} ทีละชุด (server รวมให้) — ใช้ได้กับซีรีส์/หนังหลายสิบช็อตด้วย
// สแกนตัวอักษรตามสถานะ string/escape เพื่อหาขอบเขต object ของแต่ละช็อตใน "shots": [ … ] แม้ JSON ปิดไม่ครบ
export function salvagePlanText(text) {
  const src = String(text || "");
  const fenceAt = src.lastIndexOf("```json");
  const body = fenceAt >= 0 ? src.slice(fenceAt + 7) : src;
  const start = body.indexOf("{");
  if (start < 0) return null;
  // "shots": [ ระดับบนสุดเท่านั้น (ใน structure ก็มี "shots": [1,2] — ต้องข้าม) → หาแบบนับความลึกของวงเล็บนอก string
  let shotsKey = null;
  { let depth = 0, inStr = false, esc = false;
    for (let i = start; i < body.length; i += 1) {
      const ch = body[i];
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === "\"") inStr = false; continue; }
      if (ch === "\"") {
        if (depth === 1 && body.startsWith("\"shots\"", i)) { const m = /^"shots"\s*:\s*\[/.exec(body.slice(i, i + 40)); if (m) { shotsKey = { index: i, len: m[0].length }; break; } }
        inStr = true; continue;
      }
      if (ch === "{" || ch === "[") depth += 1; else if (ch === "}" || ch === "]") depth -= 1;
    } }
  if (!shotsKey) return null;
  const arrStart = shotsKey.index + shotsKey.len;
  const header = body.slice(start, shotsKey.index); // ก่อน "shots": [ (มี "," ท้ายอยู่แล้ว)
  const shots = [];
  let depth = 0, inStr = false, esc = false, objStart = -1;
  for (let i = arrStart; i < body.length; i += 1) {
    const ch = body[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === "\"") inStr = false; continue; }
    if (ch === "\"") { inStr = true; continue; }
    if (ch === "{") { if (depth === 0) objStart = i; depth += 1; continue; }
    if (ch === "}") { depth -= 1; if (depth === 0 && objStart >= 0) { try { const o = JSON.parse(body.slice(objStart, i + 1)); if (o && typeof o === "object") shots.push(o); } catch { /* ช็อตพัง ข้าม */ } objStart = -1; } continue; }
    if (ch === "]" && depth === 0) break; // ปิด array = แผนครบ (parsePlanFromText จะผ่านอยู่แล้ว)
  }
  if (!shots.length) return null;
  let head = null;
  try { head = JSON.parse(`${header.replace(/,\s*$/, "")}}`); } catch { return null; }
  return { head, shots, lastN: Math.max(...shots.map((s, i) => Number(s.n) || i + 1)) };
}
// ดึง shots จากคำตอบต่อ ({ "shots": [ … ] } หรือ array ตรง ๆ หรือแผนเต็ม) — ใช้ salvage เดียวกันเพื่อรับกรณีถูกตัดอีก
export function extractShotsFromText(text) {
  const src = String(text || "");
  // parse ตรง ๆ ก่อน (เก็บ n เดิมไว้ — validatePlan จะรีเลข n ใหม่จาก 1 ซึ่งใช้กับชุดต่อไม่ได้)
  const raw = (t) => { try { return JSON.parse(t); } catch { try { return JSON.parse(t.replace(/[\r\n]+/g, " ")); } catch { return null; } } };
  for (const part of src.split(/```(?:json|JSON)?[ \t]*\r?\n?/).slice(1)) {
    const obj = raw(part.trim());
    if (Array.isArray(obj)) return obj.filter((x) => x && typeof x === "object");
    if (obj && Array.isArray(obj.shots)) return obj.shots.filter((x) => x && typeof x === "object");
  }
  const s = salvagePlanText(src);
  if (s) return s.shots.map((x, i) => ({ ...x, n: Number(x.n) || i + 1 }));
  // เผื่อ Gemini ส่ง array เปล่า ๆ [ {…}, {…} ]
  const m = /```(?:json)?\s*(\[[\s\S]*\])\s*```/.exec(src) || /(\[\s*\{[\s\S]*\}\s*\])/.exec(src);
  if (m) { try { const arr = JSON.parse(m[1]); if (Array.isArray(arr)) return arr.filter((x) => x && typeof x === "object"); } catch { /* ignore */ } }
  return [];
}
// รวมส่วนหัว + ช็อตทั้งหมดเป็นแผนเดียว (เรียงตาม n, ตัดซ้ำ) แล้วตรวจ schema
export function mergePlanParts(head, shots) {
  const byN = new Map();
  shots.forEach((s, i) => { const n = Number(s.n) || i + 1; if (!byN.has(n)) byN.set(n, { ...s, n }); });
  const list = [...byN.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s);
  return validatePlan({ ...head, shots: list });
}
// จำนวนช็อตที่คาดหวังจากส่วนหัว (structure) หรือจากข้อความคำขอ ("8 ช็อต")
export function expectedShotCount(head, requestText = "") {
  const fromStructure = Math.max(0, ...(Array.isArray(head?.structure) ? head.structure.flatMap((x) => (Array.isArray(x?.shots) ? x.shots.map(Number) : [])) : []).filter(Number.isFinite));
  if (fromStructure > 0) return fromStructure;
  const m = /(\d{1,3})\s*ช็อต/.exec(String(requestText || ""));
  return m ? Number(m[1]) : 0;
}
export function continuePlanPrompt(fromN, toN) {
  return `คำตอบก่อนหน้าถูกตัดหลังช็อตที่ ${fromN - 1} — ส่งต่อเฉพาะช็อตที่ ${fromN}${toN ? ` ถึง ${toN}` : " จนจบเรื่อง"} เป็น JSON ในบล็อกโค้ดเดียวรูปแบบ { "shots": [ … ] } ใช้ฟิลด์ของช็อตตาม schema เดิมครบทุกฟิลด์ (รวม props, framing, start, end) ห้ามส่งช็อตก่อนหน้าซ้ำ ห้ามส่ง characters/locations/props ซ้ำ ห้ามมีข้อความอื่น`;
}

export function validatePlan(obj) {
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.shots) || obj.shots.length === 0) {
    return { ok: false, error: "ต้องมี shots อย่างน้อย 1 ช็อต" };
  }
  const castNames = Array.isArray(obj.characters) ? obj.characters.map((c) => String(c?.name || "").trim()).filter(Boolean) : [];
  const shots = obj.shots.map((s, i) => {
    // แผนเก่าที่ไม่มี characters ใช้ตัวละครทั้งหมด; [] ที่ระบุชัดหมายถึงช็อตฉากเปล่า
    const characters = Array.isArray(s.characters) ? s.characters.map(String) : castNames.slice(0, 3);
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
      props: Array.isArray(s.props) ? s.props.map((x) => String(x || "").trim()).filter(Boolean) : [],
      framing: ["wide", "medium", "close"].includes(String(s.framing || "").toLowerCase()) ? String(s.framing).toLowerCase() : "",
      start: String(s.start || s.blocking_start || "").trim(),
      end: String(s.end || s.blocking_end || "").trim(),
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
      characters: Array.isArray(obj.characters) ? obj.characters.map((c) => ({ name: String(c.name || ""), look: String(c.look || ""), size: String(c.size || "").trim(), palette: String(c.palette || c.colors || "").trim(), voice: normalizeVoice(c.voice, c) })) : [],
      locations: Array.isArray(obj.locations) ? obj.locations.map((l) => ({ name: String(l?.name || "").trim(), look: String(l?.look || "").trim() })).filter((l) => l.name) : [],
      props: Array.isArray(obj.props) ? obj.props.map((x) => ({ name: String(x?.name || "").trim(), look: String(x?.look || "").trim(), palette: String(x?.palette || x?.colors || "").trim(), size: String(x?.size || "").trim(), scene: String(x?.scene || "").trim() })).filter((x) => x.name) : [],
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

// ล็อก 4 ชั้น (จำนวน/ขนาด/รูปร่าง/สี) — เขียนเป็นประโยคบวก "สั้น" ชั้นละประโยค (ดู docs/05 ข้อ 6 และ 22: LRT — prompt 4.7k ตัวอักษร
// ล็อกอยู่ท้าย ๆ ถูกเมิน แมว 30 cm โตเท่าตู้เย็นใน 2 วิ) → ทุกชั้นต้องอยู่ใน ~1,500 ตัวอักษรแรก
export function castLock(chars, forVideo = false) {
  const n = chars.length;
  if (!n) return `CAST: no people, animals or creatures at all — an empty set${forVideo ? ", and it stays empty for the whole clip" : ""}.`;
  const names = chars.map((c) => c.name).join(" and ");
  return forVideo
    ? `CAST LOCK: exactly ${n} character${n > 1 ? "s" : ""} — ${names} — for the whole clip; nobody and nothing alive appears, not even in the background, reflections or doorways.`
    : `CAST LOCK: exactly ${n} character${n > 1 ? "s" : ""} in this frame — ${names} — and nobody else, not even in the background, mirrors, windows or pictures.`;
}
// ล็อกขนาด — ขนาดจริง (cm) เทียบกับของในฉาก อยู่ในประโยคเดียวกับคำสั่ง "ห้ามโต/หด"
export function scaleLock(chars, { prevFrame = false, forVideo = false } = {}) {
  if (!chars.length) return "";
  const sized = chars.filter((c) => c.size);
  const sizes = sized.length ? ` (${sized.map((c) => `${c.name}: ${tidy(c.size)}`).join("; ")})` : "";
  const names = chars.map((c) => c.name).join(" and ");
  return forVideo
    ? `SCALE LOCK: ${names} ${chars.length > 1 ? "keep" : "keeps"} exactly the size of the first frame for the whole clip${sizes}, measured against the floor, furniture and props${chars.length > 1 ? " and each other" : ""}; the camera may move closer, but the body never grows or shrinks.`
    : `SCALE LOCK: draw ${names} at true real-world size${sizes} relative to the floor, furniture and props${prevFrame ? ", the same size as in the previous shot" : ""}; fit the shot with camera distance, never by enlarging the character.`;
}
// ล็อกรูปร่าง — ตัวเดิมตลอด (สายพันธุ์ รูปร่าง หน้า ลาย เสื้อผ้า)
export function formLock(chars, forVideo = false) {
  if (!chars.length) return "";
  const names = chars.map((c) => c.name).join(" and ");
  return forVideo
    ? `DESIGN LOCK: ${names} ${chars.length > 1 ? "stay" : "stays"} the exact same being${chars.length > 1 ? "s" : ""} as in the first frame — same species, body shape, proportions, face, fur/skin pattern, outfit and accessories; only pose, expression and position change.`
    : `DESIGN LOCK: ${names} must match ${chars.length > 1 ? "their" : "its"} reference image exactly — same species, body shape, proportions, face, fur/skin pattern, outfit and accessories; only the pose and expression follow FRAME.`;
}
// ล็อกสี — palette ต่อส่วน + hex; แสงเพิ่มได้แค่เงา/ไฮไลต์
export function colorLock(chars, forVideo = false) {
  const withPalette = chars.filter((c) => c.palette);
  if (!withPalette.length) return "";
  const list = withPalette.map((c) => `${c.name}: ${c.palette}`).join(" | ");
  return forVideo
    ? `COLOR LOCK: ${list} — identical base colors in every frame; light and shadow only add shading, never tint or swap a part.`
    : `COLOR LOCK: ${list} — exactly these base colors, as in the reference image and every other shot; lighting only adds shading.`;
}
// ฟิสิกส์ — LRT: แมวทะลุประตูตู้เย็น ลอยกลางอากาศ ประตูเปิดสุดทั้งที่แผนบอกแง้ม 5 cm
export function physicsLine(forVideo = true) {
  return forVideo
    ? "PHYSICS: solid things stay solid — no body passes through a door, wall, furniture or another body; every character is supported by the floor or by what it holds, nothing floats; doors, lids and drawers move only on their hinges and only as far as ACTION says."
    : "PHYSICS: every character is supported by the floor or by what it holds — nothing floats or intersects a wall, door or piece of furniture.";
}
// ห้ามเสกของเพิ่ม — LRT: ของกิน/ขวด/กล่องโผล่เต็มตู้เย็น ทั้งที่แผนไม่ได้พูดถึง
export function noNewObjectsLine(forVideo = true) {
  return forVideo
    ? "NO NEW OBJECTS: only what is visible in the first frame exists; no extra objects, food, containers, furniture, decorations, text or creatures appear during the clip — an opened door, drawer or container shows only what ACTION describes."
    : "NO EXTRA OBJECTS: apart from the listed set pieces and what the setting reference shows, add no other objects, food, containers, decorations, text or creatures.";
}
// เอฟเฟกต์: ใส่เฉพาะช็อตที่พูดถึงน้ำ/ควัน/ฝุ่น/ประกายไฟ/เวทมนตร์ (ช็อตปกติไม่ต้องเสียพื้นที่ prompt)
export const FX_WORDS = /\b(water|liquid|splash|soap|bubble|foam|smoke|steam|mist|fog|dust|spark|fire|flame|glow|magic|spell|lightning|explosion|rain|snow|wind|tornado|vortex)/i;
export function shotHasEffects(shot) { return FX_WORDS.test(`${shot?.visual || ""} ${shot?.motion || ""} ${shot?.start || ""} ${shot?.end || ""}`); }

export const LANGUAGES = [
  { id: "th", label: "ไทย", name: "Thai", speech: "ภาษาไทย" },
  { id: "en", label: "English", name: "English", speech: "English" },
];
export function language(id) { return LANGUAGES.find((l) => l.id === id) || LANGUAGES[0]; }

// ตัวละครที่ปรากฏในช็อต: ตามที่ระบุ ถ้าไม่ระบุใช้ทุกตัวของโปรเจกต์ (สูงสุด 3) — sheet ของตัวเหล่านี้ถูกแนบเป็น reference
export function shotCharacters(project, shot) {
  const all = (project.characters || []).filter((c) => c?.name);
  // [] หมายถึงช็อตฉากเปล่าจริง ๆ; fallback เป็นตัวละครทั้งหมดเฉพาะแผนเก่าที่ไม่มี field นี้เท่านั้น
  if (!Array.isArray(shot.characters)) return all.slice(0, 3);
  const listed = shot.characters.map(String).filter(Boolean);
  const inBlocking = blockingCharacters(all, shot);
  return all.filter((c) => listed.includes(c.name) || inBlocking.includes(c.name)).slice(0, 3);
}
// ตัวละครที่ start/end บอกว่าอยู่ในเฟรมแต่แผนลืมใส่ใน characters — DGJ ช็อต 13: characters [] แต่ end บอก
// "อาร์เทอร์ & ป้ามาร์ธา: standing watching" → prompt สั่ง "ฉากเปล่า ไม่มีคน" ขัดกับ END แล้วโมเดลเลือกเอง
// รูปแบบ blocking: "ชื่อ: สถานะ; ชื่อ & ชื่อ: สถานะ" — นับเฉพาะชื่อที่เป็นหัวข้อ (ก่อน ":") และสถานะไม่ใช่ "not in frame"
const OFF_FRAME = /not in (?:the )?frame|off-?screen|out of (?:the )?frame|out of (?:the )?shot|not visible|absent|gone|ไม่อยู่ในเฟรม|นอกเฟรม|ไม่อยู่ในช็อต/i;
export function blockingCharacters(chars, shot) {
  const names = new Set();
  for (const field of ["start", "end"]) {
    for (const seg of String(shot?.[field] || "").split(/[;\n]/)) {
      const at = seg.indexOf(":");
      if (at < 0) continue;
      const label = seg.slice(0, at); const state = seg.slice(at + 1);
      if (OFF_FRAME.test(state)) continue;
      for (const c of chars) if (label.includes(c.name)) names.add(c.name);
    }
  }
  return [...names];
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
  const style = imageStyleOf(project);
  return [
    `Create one establishing shot (location plate) of this place: ${loc.name}${loc.look ? ` — ${tidy(sanitizeLook(loc.look))}` : ""}.`,
    `${project.aspect === "16:9" ? "Horizontal 16:9" : "Vertical 9:16"} wide shot at eye level showing the whole set clearly: layout, walls/ground, floor, furniture, props, colors, materials, light sources and time of day.`,
    styleLine(style),
    "EMPTY SET (CRITICAL): no people, no animals, no characters, no creatures, no silhouettes, no shadows of anyone — the place only. This image is the ONLY location reference for every shot set here, so every distinctive element must be readable and memorable.",
    NO_TEXT_RULE,
    `NEGATIVE: ${NO_TEXT_NEGATIVE}, person, people, animal, character, creature, silhouette, collage, split screen, blurry, night vision.`,
  ].join("\n");
}
export const LOCATION_NEGATIVE = "different location, changed set, redesigned room, new furniture, moved furniture, different wall color, different floor, different lighting, different time of day, scene change";

// ---- props (set piece): ของชิ้นใหญ่ที่ตัวละครยืน/ปีน/จับ — 0147: เรื่องเกิดบนถาดผลไม้ 30 cm แต่ภาพฉากเป็นห้องทั้งห้อง ถาดเลยถูกเสกใหม่ทุกช็อต (5 แบบใน 8 ช็อต)
// แก้ด้วย "ภาพอ้างอิงของชิ้นนั้น" (prop plate) แนบทุกช็อตที่ใช้ + PROP LOCK ใน prompt
export function propKey(name) { return locationKey(name); }
export function projectProps(project) {
  if (!project) return [];
  const list = (project.props || []).filter((p) => p?.name);
  return list.map((p) => ({ ...p, key: p.key || propKey(p.name), shots: (project.shots || []).filter((s) => shotProps(project, s).some((x) => x.key === (p.key || propKey(p.name)))).map((s) => s.n) }));
}
// props ของช็อต: ตามที่ระบุใน shot.props; ถ้าไม่ระบุ ให้จับจากชื่อ prop ที่ปรากฏใน visual/motion (แผนเก่าไม่มี shot.props)
export function shotProps(project, shot) {
  const all = (project?.props || []).filter((p) => p?.name).map((p) => ({ ...p, key: p.key || propKey(p.name) }));
  if (!all.length) return [];
  const listed = (shot?.props || []).map(propKey).filter(Boolean);
  if (listed.length) return all.filter((p) => listed.includes(p.key));
  const text = `${shot?.visual || ""} ${shot?.motion || ""} ${shot?.start || ""}`.toLowerCase();
  return all.filter((p) => text.includes(String(p.name).toLowerCase()));
}
export function buildPropPlatePrompt(prop, project = {}) {
  const style = imageStyleOf(project);
  const loc = (project.locations || []).find((l) => l.key === locationKey(prop.scene)) || null;
  return [
    `Create one product-style reference image of this object: ${prop.name}${prop.look ? ` — ${tidy(sanitizeLook(prop.look))}` : ""}${prop.size ? ` (real-world size: ${prop.size})` : ""}.`,
    `${project.aspect === "16:9" ? "Horizontal 16:9" : "Vertical 9:16"} medium shot at eye level, the object centered and filling most of the frame so every part, tier, joint, material and edge is clearly readable; slight three-quarter angle.`,
    prop.palette ? `EXACT COLORS: ${prop.palette}. Paint each part in exactly that color, flat and unambiguous, so it can be copied in every later scene.` : "",
    loc ? `It sits in its place inside this set: ${loc.name}${loc.look ? ` — ${tidy(sanitizeLook(loc.look))}` : ""}; the set is a soft, blurred background only.` : "Plain soft-blurred background.",
    styleLine(style),
    // DGJ: ภาพอ้างอิงถังน้ำมี "น้ำสาด" การ์ตูนแบน ๆ และไม้กวาดมีรูน → ทุกช็อตก๊อปน้ำการ์ตูน + ตัวหนังสือบนด้ามไปด้วย
    "AT REST, UNMARKED: the object is shown still and at rest (any liquid inside is calm and level, no splash, no motion, no glow), and every surface is plain — no letters, runes, glyphs, symbols or writing anywhere on it.",
    "EMPTY (CRITICAL): no people, no animals, no characters, no creatures, no hands — the object only. This image is the ONLY reference for this object in every shot, so its structure must be exact and memorable.",
    NO_TEXT_RULE,
    `NEGATIVE: ${NO_TEXT_NEGATIVE}, person, people, animal, character, creature, hand, silhouette, collage, split screen, blurry.`,
  ].filter(Boolean).join("\n");
}
// ล็อก prop ในช็อต — ภาพ: อ้าง reference image; วิดีโอ: คงโครง/สี/ขนาดตลอดคลิป
export function propLock(props, refIdx = [], forVideo = false) {
  if (!props.length) return "";
  const desc = props.map((p, i) => `${p.name}${refIdx[i] ? ` = reference image ${refIdx[i]}` : ""}${p.look ? `: ${tidy(sanitizeLook(p.look))}` : ""}${p.size ? ` — ${tidy(p.size)}` : ""}${p.palette ? ` — colors: ${p.palette}` : ""}`).join("; ");
  return forVideo
    ? `PROP LOCK: ${desc} — same structure, parts, colors and size from the first frame to the last; it never changes shape or turns into another object.`
    : `PROP LOCK: ${desc} — draw each set piece exactly as in its reference image (structure, parts, materials, colors, real-world size); only the camera angle changes, and characters stand only on the declared floor/set pieces.`;
}
// ขนาดช็อต (framing): จากแผน หรือเดาจาก visual — และคำสั่งให้ภาพ "จัดเฟรมตามนี้" ไม่ก๊อปมุมของภาพฉาก (0147: storyboard ก๊อปมุมกว้างของภาพฉากทั้งเฟรม)
export function framingOf(shot) {
  const f = String(shot?.framing || "").toLowerCase();
  if (["wide", "medium", "close"].includes(f)) return f;
  const v = String(shot?.visual || "").toLowerCase();
  if (/close[- ]?up|extreme close|macro|tight shot|insert shot/.test(v)) return "close";
  if (/wide shot|establishing|full shot|long shot|whole (room|set|table)/.test(v)) return "wide";
  if (/medium|mid[- ]shot|waist|two[- ]shot/.test(v)) return "medium";
  return "medium";
}
export function framingLine(shot, chars = []) {
  const f = framingOf(shot);
  const who = chars.length ? chars.map((c) => c.name).join(" and ") : "the subject";
  if (f === "close") return `FRAMING: CLOSE-UP — ${who}'s face/hands fill most of the frame height; the set is a soft blurred background. Achieve this by placing the camera close, not by enlarging the character.`;
  if (f === "wide") return `FRAMING: WIDE SHOT — the whole set is visible; ${who} appears at true scale inside it, even if small.`;
  return `FRAMING: MEDIUM SHOT — ${who} fills roughly half of the frame height, seen from a camera placed close to ${chars.length > 1 ? "them" : "it"}; the set around is background. Achieve this by camera distance, never by enlarging the character.`;
}

const tidy = (t) => String(t || "").trim().replace(/[.。]+$/, "");
const promptText = (t) => String(t || "").replace(/\s+/g, " ").trim();
const promptQuote = (t) => promptText(t).replace(/["“”]/g, "'");
export function buildCharacterSheetPrompt(character, project = {}) {
  const style = imageStyleOf(project, character);
  return [
    `Create one identity reference image (character sheet) of this character: ${character.name}${character.look ? ` — ${tidy(sanitizeLook(character.look))}` : ""}${character.size ? ` (real-world size: ${character.size})` : ""}.`,
    character.palette ? `EXACT COLORS: ${character.palette}. Paint each part in exactly that color, flat and unambiguous, so it can be copied in every later scene.` : "",
    styleLine(style),
    "Single character only, full body, facing camera, neutral friendly pose, on a plain solid light-gray studio background (no scenery, no props), soft even lighting. Clothing and skin are plain — no letters, symbols or writing on them.",
    "Show the face (both eyes and the mouth), hair, eyes, skin/fur color, body proportions, exact number and shape of limbs, outfit and signature details clearly — this image will be the ONLY identity reference for every later scene, so every distinctive feature must be readable.",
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
  const style = imageStyleOf(project);
  const loc = locationFor(project, shot);
  // reference ที่แนบให้ภาพ storyboard: sheet ตัวละคร 1..n → ภาพฉาก (ถ้ามี) → ภาพ prop ของช็อต (ถ้ามี, ตามลำดับ shotProps) → เฟรมของช็อตก่อน (ถ้ามี) — runner บอกผ่าน opts ว่าแนบจริงไหม
  const hasPlate = opts.locationPlate !== undefined ? Boolean(opts.locationPlate) : Boolean(loc?.file);
  const props = shotProps(project, shot);
  // opts.propPlates = รายการ key ของ prop ที่ runner แนบภาพจริง (เรียงตาม shotProps) — ไม่ส่ง = ถือว่าแนบทุกตัวที่มีไฟล์
  const attachedProps = Array.isArray(opts.propPlates) ? opts.propPlates : props.filter((p) => p.file).map((p) => p.key);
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
  const styleText = styleLineShort(style);
  const fx = styleSpec(style).fx;
  const framing = framingOf(shot);
  let refIdx = chars.length;
  const plateIdx = hasPlate ? ++refIdx : 0;
  const propIdx = props.map((p) => (attachedProps.includes(p.key) ? ++refIdx : 0));
  const prevIdx = hasPrev ? ++refIdx : 0;
  // ตัวละคร: ใครคือ reference ภาพไหน (ภาพ) / ใครอยู่ในคลิป (วิดีโอ) → ตามด้วยล็อก 3 ชั้น: จำนวน (castLock) ขนาด (scaleLock) รูปร่าง (formLock)
  const castImage = chars.length
    ? `CAST: ${chars.map((c, i) => `${c.name} (${pron(c)}) = reference image ${i + 1}${c.look ? `: ${tidy(sanitizeLook(c.look))}` : ""}${c.size ? ` — ${tidy(c.size)}` : ""}`).join("; ")}.`
    : "";
  const castVideo = chars.length
    ? `CAST: ${chars.map((c) => `${c.name} (${pron(c)})${c.look ? `: ${tidy(sanitizeLook(c.look))}` : ""}`).join("; ")} — exactly as they look in the first frame.`
    : "";
  // ตำแหน่ง (blocking): เฟรมแรกของช็อตนี้ต้องเริ่มจากจุดที่ช็อตก่อนจบ — ส่ง end ของช็อตก่อนเป็นข้อความเสมอ (ใช้ได้แม้เจนขนานที่ยังไม่มีเฟรมก่อนหน้าให้แนบ)
  const prevShot = (project.shots || [])[(project.shots || []).indexOf(shot) - 1] || null;
  // tidy: แผนจาก Gemini มักปิดท้ายด้วย "." อยู่แล้ว → กันจุดซ้อน ".." เมื่อเราต่อประโยค
  const prevEnd = tidy(prevShot?.end);
  const start = tidy(shot.start);
  const end = tidy(shot.end);
  const sameAsPrev = start && prevEnd && start.toLowerCase() === prevEnd.toLowerCase();
  const blockingImage = [
    start ? `BLOCKING (first frame${sameAsPrev ? ", exactly where the previous shot ended" : ""}): ${start}.` : "",
    prevEnd && !sameAsPrev ? `The previous shot ended with: ${prevEnd}. This frame starts from exactly that state — every character in the same spot of the set (inside/outside, same shelf/level, same side); only the camera may differ.` : "",
  ].filter(Boolean).join(" ");
  const blockingVideo = [
    start ? `START: ${start}.` : "",
    end ? `END (last frame): ${end}. The clip ends in exactly this state (the next shot starts from it); movement happens only along visible paths, never by cutting or teleporting.` : "",
  ].filter(Boolean).join(" ");
  // เดิมขึ้นต้นว่า "storyboard frame" → DGJ ช็อต 11 ได้ภาพ "สตอรี่บอร์ด 3 ช่อง" ซ้อนกันในเฟรมเดียว แล้ววิดีโอก็เจนจากภาพนั้น
  // → ประกาศเป็น "ภาพนิ่งจากหนัง 1 ภาพ 1 จังหวะ 1 มุมกล้อง" ตั้งแต่บรรทัดแรก และให้สไตล์อยู่บรรทัดที่สอง ก่อนรายละเอียดทั้งหมด
  // ลำดับ = ความสำคัญ (LRT 19/9: prompt 4.7k ตัวอักษรที่ล็อกอยู่ท้าย ๆ ถูกเมิน) — สไตล์ → เฟรม/การกระทำ → ตำแหน่ง → ฟิสิกส์+ขนาด → ตัวละคร → ห้ามเสกของ → prop → ฉาก/กล้อง → เสียง
  const fxImage = shotHasEffects(shot) ? `EFFECTS: any water, soap, dust, smoke, sparks or magic glow in this frame: ${fx}.` : "";
  const fxVideo = shotHasEffects(shot) ? `EFFECTS: water, soap, dust, smoke, sparks and magic glow are ${fx}; they obey the scene's lighting and gravity and never change the look of the characters or the set.` : "";
  const imagePrompt = [
    `A single ${aspect} film still: the first frame of one ${sec}-second shot. One image, one moment, one camera view, filling the whole frame edge to edge.`,
    styleText,
    `FRAME: ${stripStyleWords(shot.visual)}`,
    framingLine(shot, chars),
    blockingImage,
    physicsLine(false),
    scaleLock(chars, { prevFrame: hasPrev }),
    castImage,
    castLock(chars, false),
    formLock(chars, false),
    colorLock(chars, false),
    chars.length ? "Natural anatomy (four legs per animal, two arms and two legs per person); every character's face — both eyes and the mouth — is visible." : "",
    noNewObjectsLine(false),
    propLock(props, propIdx, false),
    sceneName ? (hasPlate
      ? `SETTING: ${sceneName} — reference image ${plateIdx} shows what this place looks like (layout, furniture, materials, colors, light, time of day): reuse that look, but do NOT copy its framing or camera position — frame this shot as described in FRAMING and FRAME.`
      : `SETTING: ${sceneName}${loc?.look ? ` — ${tidy(sanitizeLook(loc.look))}` : ""}.`) : "",
    hasPrev
      ? `CONTINUITY: reference image ${prevIdx} is the previous shot's frame — same time of day, lighting and props; positions follow the story${shot.continuity ? ` (${tidy(shot.continuity)})` : ""}.`
      : (shot.continuity ? `CONTINUITY: ${tidy(shot.continuity)}.` : ""),
    fxImage,
    "One clean full-bleed cinematic frame with no on-screen text, captions or logos.",
  ].filter(Boolean).join("\n");
  const others = chars.filter((c) => c !== speaker).map((c) => c.name);
  const audio = shot.dialogue && speaker
    ? `AUDIO: ${speaker.name} speaks ${lang.name} with a ${voiceProfile(speaker.voice, speaker).desc}, lips in sync, saying exactly once: "${promptQuote(shot.dialogue)}". ${others.length ? `${others.join(", ")} ${others.length > 1 ? "stay" : "stays"} silent. ` : ""}${shot.sound ? `Ambient sound: ${tidy(promptText(shot.sound))}. ` : ""}No music, no narrator, no other voices, no other language.`
    : `AUDIO: no dialogue, no voice-over, no music${shot.sound ? `; ambient sound only: ${tidy(promptText(shot.sound))}` : "; natural ambient sound only"}.`;
  const action = promptText(stripStyleWords(shot.motion)) || (chars.length
    ? "Hold the opening pose with natural breathing and subtle environmental motion for the full shot."
    : "Keep the empty set unchanged with only subtle ambient environmental motion for the full shot.");
  const framingWord = { close: "close-up", wide: "wide shot", medium: "medium shot" }[framing];
  const videoPrompt = [
    mode === "i2v"
      ? `One continuous ${sec}-second ${aspect} shot: a single take from one camera, no cuts. The clip starts exactly on the provided first frame and keeps its characters, set, lighting and rendering style throughout.`
      : `One continuous ${sec}-second ${aspect} shot: a single take from one camera, no cuts. The reference image is the first frame: keep its characters, set, lighting and rendering style throughout.`,
    styleText,
    `ACTION: ${action}`,
    blockingVideo,
    physicsLine(true),
    scaleLock(chars, { forVideo: true }),
    castVideo,
    castLock(chars, true),
    formLock(chars, true),
    colorLock(chars, true),
    noNewObjectsLine(true),
    propLock(props, [], true),
    `CAMERA: one ${framingWord} at eye level, locked off or moving slowly and smoothly; any push-in, pan or reframing is done by moving the camera${chars.length ? `; ${chars.map((c) => c.name).join(" and ")} ${chars.length > 1 ? "stay" : "stays"} inside the frame unless ACTION says otherwise, with both eyes and mouth visible when facing the camera` : ""}.`,
    sceneName ? `SETTING: ${sceneName} — the same place for the whole clip: no cut, no scene change.` : "No cut, no scene change.",
    fxVideo,
    audio,
    "Natural anatomy throughout; no on-screen text, captions, subtitles or comic effects.",
  ].filter(Boolean).join("\n");
  return { imagePrompt, videoPrompt, refs: { plateIdx, propIdx, prevIdx } };
}
