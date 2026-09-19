// ล็อกความคงที่ใน prompt (catalog.mjs): props / framing / ลำดับ reference / blocking — บทเรียนจาก 0143, 0144, 0147
import test from "node:test";
import assert from "node:assert/strict";
import { buildShotPrompts, shotProps, projectProps, framingOf, buildPropPlatePrompt, validatePlan, buildBriefPrompt, shotCharacters } from "../shared/catalog.mjs";

const project = {
  imageStyle: "3D Pixar", aspect: "9:16", language: "th",
  characters: [
    { name: "เบอร์รี่", look: "a strawberry with two vine arms.", size: "6 cm tall", palette: "body: red #E0261D; leaves: green #3FA34D", voice: "เสียงชาย 01" },
    { name: "แปงโก้", look: "a banana", size: "18 cm tall", palette: "peel: yellow #F7D33D", voice: "เสียงชาย 02" },
  ],
  locations: [{ key: "โต๊ะอาหารยามค่ำ", name: "โต๊ะอาหารยามค่ำ", look: "dining table at twilight", file: "x.jpg" }],
  props: [
    { key: "ถาดผลไม้", name: "ถาดผลไม้", look: "three-tier white porcelain fruit stand.", palette: "porcelain: white #F5F5F5", size: "30 cm tall, 28 cm wide", scene: "โต๊ะอาหารยามค่ำ", file: "p.jpg" },
    { key: "แอปเปิล", name: "แอปเปิล", look: "green apple", palette: "skin: green #7CB342", size: "8 cm", scene: "โต๊ะอาหารยามค่ำ" },
  ],
  shots: [
    { n: 1, sec: 8, scene: "โต๊ะอาหารยามค่ำ", characters: ["เบอร์รี่"], props: ["ถาดผลไม้"], framing: "medium", visual: "เบอร์รี่ stands on the bottom tier", motion: "looks up", start: "เบอร์รี่: on the bottom tier of ถาดผลไม้, facing the pillar", end: "เบอร์รี่: same spot, crouched", dialogue: "ไป!", speaker: "เบอร์รี่" },
    { n: 2, sec: 8, scene: "โต๊ะอาหารยามค่ำ", characters: ["แปงโก้"], visual: "Close-up of แปงโก้ leaning on the แอปเปิล next to ถาดผลไม้", motion: "sighs", start: "แปงโก้: on the bottom tier, leaning on แอปเปิล", end: "แปงโก้: same", dialogue: "", speaker: "" },
  ],
};

test("shotProps: ใช้ shot.props ถ้ามี ไม่งั้นจับจากชื่อใน visual/motion/start", () => {
  assert.deepEqual(shotProps(project, project.shots[0]).map((p) => p.name), ["ถาดผลไม้"]);
  assert.deepEqual(shotProps(project, project.shots[1]).map((p) => p.name), ["ถาดผลไม้", "แอปเปิล"]);
  assert.deepEqual(projectProps(project).map((p) => [p.name, p.shots]), [["ถาดผลไม้", [1, 2]], ["แอปเปิล", [2]]]);
});

test("framingOf: จากแผนก่อน ไม่งั้นเดาจาก visual", () => {
  assert.equal(framingOf(project.shots[0]), "medium");
  assert.equal(framingOf(project.shots[1]), "close");
  assert.equal(framingOf({ visual: "Wide establishing shot of the kitchen" }), "wide");
  assert.equal(framingOf({ visual: "Eye-level shot of a cat" }), "medium");
});

test("buildShotPrompts: ลำดับ reference = ตัวละคร → ฉาก → props ที่แนบจริง → เฟรมก่อน และมี FRAMING/PROP LOCK/CAMERA", () => {
  const r = buildShotPrompts(project, project.shots[1], { locationPlate: true, propPlates: ["ถาดผลไม้"], prevFrame: true });
  assert.equal(r.refs.plateIdx, 2);
  assert.deepEqual(r.refs.propIdx, [3, 0]); // แอปเปิลไม่มีภาพ → ไม่มีเลข
  assert.equal(r.refs.prevIdx, 4);
  assert.match(r.imagePrompt, /FRAMING: CLOSE-UP/);
  assert.match(r.imagePrompt, /PROP LOCK: ถาดผลไม้ = reference image 3: three-tier white porcelain fruit stand — 30 cm tall, 28 cm wide — colors: porcelain: white #F5F5F5; แอปเปิล: green apple/);
  assert.match(r.imagePrompt, /do NOT copy its framing or camera position/);
  assert.match(r.imagePrompt, /The previous shot ended with: เบอร์รี่: same spot, crouched/);
  assert.match(r.videoPrompt, /PROP LOCK: ถาดผลไม้: three-tier/);
  assert.match(r.videoPrompt, /CAMERA: one close-up at eye level.*any push-in, pan or reframing is done by moving the camera/);
  assert.match(r.videoPrompt, /COLOR LOCK: แปงโก้: peel: yellow #F7D33D/);
  // ไม่แนบ prop เลย → ไม่มีเลข reference แต่ยังล็อกด้วยข้อความ
  const none = buildShotPrompts(project, project.shots[0], { locationPlate: false, propPlates: [] });
  assert.deepEqual(none.refs.propIdx, [0]);
  assert.match(none.imagePrompt, /PROP LOCK: ถาดผลไม้: three-tier/);
  assert.match(none.imagePrompt, /FRAMING: MEDIUM SHOT — เบอร์รี่ fills roughly half/);
});

test("prompt พื้นฐาน: เคารพภาษาพูด, ช็อตฉากเปล่า และไม่ใช้ visual แทน action", () => {
  const brief = buildBriefPrompt({ kind: "viral", platform: "tiktok", shotCount: 1, shotSeconds: 8, language: "en" });
  assert.match(brief, /dialogue ทุกช็อตต้องใช้ English เท่านั้น/);
  assert.match(brief, /"dialogue": string \(English only\)/);
  assert.doesNotMatch(brief, /"dialogue": string \(ภาษาไทย/);

  const emptyShot = { n: 1, sec: 8, scene: "โต๊ะอาหารยามค่ำ", characters: [], visual: "An empty dining table", motion: "", dialogue: "" };
  assert.deepEqual(shotCharacters(project, emptyShot), []);
  const empty = buildShotPrompts(project, emptyShot, { locationPlate: true });
  assert.match(empty.imagePrompt, /CAST: no people, animals or creatures at all/);
  assert.match(empty.videoPrompt, /ACTION: Keep the empty set unchanged with only subtle ambient environmental motion/);
  assert.doesNotMatch(empty.videoPrompt, /ACTION: An empty dining table/);
  const legacy = validatePlan({ characters: project.characters, shots: [{ visual: "Legacy shot without characters" }] });
  assert.deepEqual(legacy.plan.shots[0].characters, ["เบอร์รี่", "แปงโก้"]);

  const spoken = buildShotPrompts(project, { ...project.shots[0], dialogue: "ไป \"เดี๋ยวนี้\"\nเลย" });
  assert.match(spoken.videoPrompt, /saying exactly once: "ไป 'เดี๋ยวนี้' เลย"/);
});

test("buildPropPlatePrompt: วัตถุเดี่ยว ไม่มีตัวละคร มีสี/ขนาด/ฉากเบลอ", () => {
  const p = buildPropPlatePrompt(project.props[0], project);
  assert.match(p, /product-style reference image of this object: ถาดผลไม้ — three-tier white porcelain fruit stand \(real-world size: 30 cm tall, 28 cm wide\)/);
  assert.match(p, /EXACT COLORS: porcelain: white #F5F5F5/);
  assert.match(p, /inside this set: โต๊ะอาหารยามค่ำ/);
  assert.match(p, /no hands — the object only/);
});

test("validatePlan: รับ props/framing/start/end ของแผน", () => {
  const r = validatePlan({ logline: "x", kind: "viral", characters: [{ name: "A", look: "l", size: "1 cm", palette: "p", voice: "เสียงชาย 01" }], locations: [{ name: "L", look: "k" }], props: [{ name: "P", look: "pl", palette: "pp", size: "9 cm", scene: "L" }], shots: [{ n: 1, sec: 8, scene: "L", characters: ["A"], props: ["P"], framing: "Close", visual: "v", motion: "m", start: "A: here", end: "A: there", dialogue: "" }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan.props, [{ name: "P", look: "pl", palette: "pp", size: "9 cm", scene: "L" }]);
  assert.deepEqual(r.plan.shots[0].props, ["P"]);
  assert.equal(r.plan.shots[0].framing, "close");
});

// ---- แผนถูกตัดกลางทาง → กู้ส่วนหัว+ช็อตที่ครบ แล้วรวมกับช็อตที่ขอต่อ
import { salvagePlanText, extractShotsFromText, mergePlanParts, expectedShotCount, continuePlanPrompt } from "../shared/catalog.mjs";

const HEAD = { logline: "x", kind: "viral", characters: [{ name: "A", look: "l", size: "1 cm", palette: "p", voice: "เสียงชาย 01" }], locations: [{ name: "L", look: "k" }], props: [{ name: "P", look: "pl", palette: "pp", size: "9 cm", scene: "L" }], structure: [{ label: "a", shots: [1, 2] }, { label: "b", shots: [3, 4] }] };
const shot = (n) => ({ n, sec: 8, scene: "L", characters: ["A"], props: ["P"], framing: "medium", visual: `v${n} with "quotes" and {braces}`, motion: `m${n}`, start: `A: s${n}`, end: `A: e${n}`, dialogue: "" });

test("salvagePlanText: ข้าม \"shots\" ใน structure, เก็บเฉพาะช็อตที่ปิดวงเล็บครบ", () => {
  const full = JSON.stringify({ ...HEAD, shots: [shot(1), shot(2), shot(3)] }, null, 2);
  const cut = "```json\n" + full.slice(0, full.lastIndexOf('"motion": "m3"') + 8); // ตัดกลางช็อต 3
  const s = salvagePlanText(cut);
  assert.equal(s.shots.length, 2);
  assert.equal(s.lastN, 2);
  assert.deepEqual(Object.keys(s.head), ["logline", "kind", "characters", "locations", "props", "structure"]);
  assert.equal(expectedShotCount(s.head, ""), 4);
  assert.equal(expectedShotCount({}, "วางแผน 8 ช็อต × 8 วินาที"), 8);
  assert.equal(salvagePlanText("no json here"), null);
});

test("extractShotsFromText + mergePlanParts: รวมช็อตต่อ (ตัดซ้ำ เรียง n) แล้วผ่าน schema", () => {
  const cont = "```json\n" + JSON.stringify({ shots: [shot(3), shot(4)] }) + "\n```";
  const more = extractShotsFromText(cont);
  assert.equal(more.length, 2);
  const merged = mergePlanParts(HEAD, [shot(1), shot(2), shot(2), ...more]);
  assert.equal(merged.ok, true);
  assert.deepEqual(merged.plan.shots.map((s) => s.n), [1, 2, 3, 4]);
  assert.equal(merged.plan.shots[2].start, "A: s3");
  assert.equal(merged.plan.props.length, 1);
  // ต่อมาถูกตัดอีก → ยังกู้ช็อตที่ครบได้
  const cutAgain = "```json\n" + JSON.stringify({ shots: [shot(5), shot(6)] }).slice(0, -20);
  assert.equal(extractShotsFromText(cutAgain).length, 1);
  assert.match(continuePlanPrompt(3, 4), /ช็อตที่ 3 ถึง 4/);
});

// ---- DGJ-UAN3ZR (16/9/2569): 3D ผสม 2D/ภาพถ่าย, สตอรี่บอร์ด 3 ช่องในเฟรมเดียว, รูนบนไม้กวาดกลายเป็นตัวหนังสือ, ตัวละครใน END แต่ไม่อยู่ใน characters
import { styleSpec, styleLine, sanitizeLook, stripStyleWords, blockingCharacters, buildCharacterSheetPrompt, PLAN_RULES } from "../shared/catalog.mjs";

test("styleSpec: สไตล์เดียวครอบคลุมตัวละคร ฉาก และเอฟเฟกต์ — 3D ไม่ใช่ 'clean shapes, soft shading'", () => {
  assert.match(styleSpec("3D Pixar").render, /fully rendered 3D CGI/);
  assert.match(styleSpec("3D Animation").fx, /never flat 2D cartoon/);
  assert.match(styleSpec("Anime").render, /2D Japanese anime/);
  assert.match(styleSpec("การ์ตูน 2D").render, /flat 2D cartoon/);
  assert.match(styleSpec("Photoreal").render, /photorealistic live-action/);
  assert.match(styleSpec("อัตโนมัติตามภาพอ้างอิง").render, /reference images/);
  assert.match(styleLine("3D Pixar"), /^STYLE \(one look for everything\): 3D Pixar — /);
  assert.match(styleLine("3D Pixar"), /every effect \(water, soap, dust, smoke, sparks, magic glow\) share this single style/);
});

test("sanitizeLook: ตัดคำสไตล์และรูน/ตัวหนังสือออกจาก look ของ Gemini", () => {
  assert.equal(sanitizeLook("A photorealistic slender Caucasian man in his late 30s, wearing a dusty navy velvet robe."), "A slender Caucasian man in his late 30s, wearing a dusty navy velvet robe.");
  assert.equal(sanitizeLook("An old wooden broom with stiff bristles tied with twine and enchanted glowing runes carved along the shaft."), "An old wooden broom with stiff bristles tied with twine.");
  assert.equal(sanitizeLook("A 3D cartoon cat, cel-shaded, with a tiny bell"), "A cat, with a tiny bell");
  assert.equal(stripStyleWords("Wide shot, photorealistic, of the attic"), "Wide shot, of the attic");
  assert.equal(sanitizeLook(""), "");
});

test("blockingCharacters/shotCharacters: ตัวละครที่ start/end บอกว่าอยู่ในเฟรมถูกนับ แม้แผนลืมใส่ใน characters; 'not in frame' ไม่นับ", () => {
  const chars = [{ name: "อาร์เทอร์" }, { name: "ป้ามาร์ธา" }];
  assert.deepEqual(blockingCharacters(chars, { start: "สวนหลังบ้าน: wet; ละอองแสง: expanding", end: "สวนหลังบ้าน: clean; อาร์เทอร์ & ป้ามาร์ธา: standing watching" }), ["อาร์เทอร์", "ป้ามาร์ธา"]);
  assert.deepEqual(blockingCharacters(chars, { start: "อาร์เทอร์: not in frame; พายุหมุน: landing in garden", end: "อาร์เทอร์: not in frame; พายุหมุน: approaching" }), []);
  // ชื่อที่โผล่ในสถานะของคนอื่นไม่นับ (อาร์เทอร์ยืนห่างจากป้า แต่ป้าเองไม่อยู่ในเฟรม)
  assert.deepEqual(blockingCharacters(chars, { start: "อาร์เทอร์: 2 m from ป้ามาร์ธา, facing the fence; ป้ามาร์ธา: off-screen", end: "" }), ["อาร์เทอร์"]);
  const p = { characters: chars, shots: [] };
  assert.deepEqual(shotCharacters(p, { characters: [], end: "อาร์เทอร์ & ป้ามาร์ธา: standing watching" }).map((c) => c.name), ["อาร์เทอร์", "ป้ามาร์ธา"]);
  assert.deepEqual(shotCharacters(p, { characters: [], start: "อาร์เทอร์: not in frame" }).map((c) => c.name), []);
});

test("buildShotPrompts: ภาพเป็น 'film still' ไม่ใช่ 'storyboard', สไตล์บรรทัดที่ 2 ทั้งภาพและวิดีโอ, look ไม่มีคำสไตล์, มี EFFECTS", () => {
  const proj = { ...project, characters: [{ ...project.characters[0], look: "a photorealistic strawberry with two vine arms and glowing runes on its leaves." }] };
  const r = buildShotPrompts(proj, proj.shots[0], { locationPlate: false, propPlates: [] });
  const img = r.imagePrompt.split("\n"), vid = r.videoPrompt.split("\n");
  assert.match(img[0], /^A single 9:16 vertical film still: the first frame of one 8-second shot\. One image, one moment, one camera view/);
  assert.doesNotMatch(r.imagePrompt, /storyboard/i);
  assert.match(img[1], /^STYLE \(one look for everything\): 3D Pixar — a fully rendered 3D CGI/);
  assert.match(vid[0], /^One continuous 8-second 9:16 vertical shot: a single take from one camera, no cuts\./);
  assert.match(vid[1], /^STYLE \(one look for everything\): 3D Pixar/);
  assert.match(r.imagePrompt, /CAST: เบอร์รี่ \(male, he\/him\) = reference image 1: a strawberry with two vine arms — 6 cm tall/);
  assert.doesNotMatch(r.videoPrompt, /photorealistic strawberry|runes/);
  // EFFECTS ใส่เฉพาะช็อตที่พูดถึงน้ำ/ควัน/ประกายไฟ ฯลฯ — ช็อตนี้ไม่มี
  assert.doesNotMatch(r.imagePrompt, /EFFECTS:/);
  assert.doesNotMatch(r.videoPrompt, /EFFECTS:/);
  const fxShot = buildShotPrompts(proj, { ...proj.shots[0], motion: "a bucket tips over, splashing soapy water across the floor" }, { locationPlate: false, propPlates: [] });
  assert.match(fxShot.imagePrompt, /EFFECTS: any water, soap, dust, smoke, sparks or magic glow in this frame: physically simulated 3D effects/);
  assert.match(fxShot.videoPrompt, /EFFECTS: water, soap, dust, smoke, sparks and magic glow are physically simulated 3D effects/);
  // ลำดับ: PHYSICS + SCALE LOCK อยู่ก่อน CAST (LRT: ล็อกท้าย prompt ถูกเมิน) และมี NO NEW OBJECTS
  const vl = r.videoPrompt.split("\n").map((l) => l.split(":")[0]);
  assert.ok(vl.indexOf("PHYSICS") < vl.indexOf("CAST") && vl.indexOf("SCALE LOCK") < vl.indexOf("CAST") && vl.indexOf("ACTION") === 2, vl.join(","));
  assert.match(r.videoPrompt, /NO NEW OBJECTS: only what is visible in the first frame exists/);
  assert.match(r.imagePrompt, /NO EXTRA OBJECTS: apart from the listed set pieces/);
  assert.match(r.videoPrompt, /PHYSICS: solid things stay solid/);
  assert.match(r.videoPrompt, /CAMERA: one medium shot at eye level.*เบอร์รี่ stays inside the frame unless ACTION says otherwise/);
});

test("prompt sheet/prop: สไตล์เดียวกัน, prop นิ่งไม่มีน้ำสาด ไม่มีรูน, look ถูกล้าง", () => {
  const sheet = buildCharacterSheetPrompt({ name: "อาร์เทอร์", look: "A photorealistic man in a navy robe.", palette: "robe: navy #1B263B" }, { imageStyle: "3D Animation" });
  assert.match(sheet, /character sheet\) of this character: อาร์เทอร์ — A man in a navy robe\./);
  assert.match(sheet, /STYLE \(one look for everything\): 3D Animation — a fully rendered 3D CGI/);
  assert.doesNotMatch(sheet, /ART STYLE|clean shapes, soft shading/);
  const plate = buildPropPlatePrompt({ name: "ถังน้ำไม้", look: "An oak bucket filled to the brim with splashing soapy water and glowing runes.", palette: "wood: #4A3B32", size: "30 cm", scene: "ห้องใต้หลังคา" }, { imageStyle: "3D Animation", locations: [] });
  assert.match(plate, /reference image of this object: ถังน้ำไม้ — An oak bucket filled to the brim with splashing soapy water/);
  assert.doesNotMatch(plate.split("\n")[0], /runes/);
  assert.match(plate, /AT REST, UNMARKED: .*any liquid inside is calm and level, no splash.*no letters, runes, glyphs, symbols or writing/);
  assert.ok(PLAN_RULES.some((r) => /ห้ามใส่คำระบุสไตล์ภาพ/.test(r)) && PLAN_RULES.some((r) => /รูน/.test(r)) && PLAN_RULES.some((r) => /not in frame/.test(r)));
});

// ---- โมเดล: Lower Priority บังคับ 8 วิทุกช็อต (ฟรีล้วน) · hybrid = 8 วิ Veo ฟรี + 4/6/10 วิ Omni ตามแผน
import { resolveShotModel, shotSeconds, estimateCredits, VIDEO_FAMILIES, IMAGE_STYLES } from "../shared/catalog.mjs";

test("veo_free: fixedSeconds 8 — ช็อต 4/6/10 ในแผนถูกเจนเป็น 8 วิ ฟรี และมี hint แนะนำ Omni Flash", () => {
  const fam = VIDEO_FAMILIES.find((f) => f.id === "veo_free");
  assert.equal(fam.fixedSeconds, 8);
  assert.match(fam.hint, /Omni Flash/);
  for (const sec of [4, 6, 8, 10]) { const m = resolveShotModel("veo_free", sec); assert.equal(m.seconds, 8); assert.equal(m.credits, 0); assert.match(m.label, /^Veo 3\.1 Lite \[Lower Priority\] 8s/); }
  assert.equal(shotSeconds("veo_free", 4), 8);
  const est = estimateCredits([{ n: 1, sec: 4 }, { n: 2, sec: 10 }], "veo_free");
  assert.deepEqual([est.videos, est.seconds, est.free, est.paidShots], [0, 16, true, []]);
});

test("hybrid: 8 วิ = Veo ฟรี, อื่น = Omni Flash เสียเครดิต ตามความยาวที่ AI วางไว้", () => {
  assert.equal(VIDEO_FAMILIES[1].id, "hybrid");
  assert.equal(resolveShotModel("hybrid", 8).label, "Veo 3.1 Lite [Lower Priority] 8s · I2V");
  assert.equal(resolveShotModel("hybrid", 8).credits, 0);
  assert.deepEqual(resolveShotModel("hybrid", 6), { model: "abra_r2v_6s", credits: 10, seconds: 6, label: "Omni Flash 6s", mode: "r2v" });
  const est = estimateCredits([{ n: 1, sec: 4 }, { n: 2, sec: 8 }, { n: 3, sec: 10 }], "hybrid");
  assert.deepEqual([est.videos, est.seconds, est.paidShots], [7 + 15, 22, [1, 3]]);
  // omni: ทุกช็อตตามแผน เสียเครดิตหมด
  assert.equal(estimateCredits([{ n: 1, sec: 8 }], "omni").videos, 12);
  assert.ok(IMAGE_STYLES.includes("3D Realistic") && IMAGE_STYLES.includes("การ์ตูน 2D"));
});

import { DEFAULT_IMAGE_STYLE, AUTO_IMAGE_STYLE, imageStyleOf } from "../shared/catalog.mjs";
test("สไตล์เริ่มต้น = 3D Animation; 'อัตโนมัติตามภาพอ้างอิง' ยังเลือกได้และหมายถึงตามภาพอ้างอิง", () => {
  assert.equal(DEFAULT_IMAGE_STYLE, "3D Animation");
  assert.equal(IMAGE_STYLES[0], "3D Animation");
  assert.ok(IMAGE_STYLES.includes(AUTO_IMAGE_STYLE));
  assert.equal(imageStyleOf({ imageStyle: AUTO_IMAGE_STYLE }, { style: "Anime" }), "Anime");
  assert.equal(imageStyleOf({}, {}), AUTO_IMAGE_STYLE);
  assert.match(styleSpec(AUTO_IMAGE_STYLE).render, /reference images/);
  assert.match(buildBriefPrompt({ kind: "viral", platform: "tiktok", shotCount: 1, shotSeconds: 8, imageStyle: DEFAULT_IMAGE_STYLE }), /สไตล์ภาพ 3D Animation/);
});
