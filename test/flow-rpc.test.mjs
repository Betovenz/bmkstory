// flow-rpc (bridge) + extension/src/content/flow.js — ตัวอย่างจริงจาก Floe.har (14/9/2569): payload/response ของ batchexecute
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { imageSize, cropRect } from "../server/flow-rpc.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// โหลด content script ในโหมดทดสอบ (เปิด hook แทนการผูก chrome.runtime)
// ค่าที่ออกจาก vm เป็นคนละ realm → assert.deepEqual (strict) ไม่ยอมรับ ใช้เทียบผ่าน JSON แทน
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
function loadFlowScript() {
  const src = fs.readFileSync(path.join(ROOT, "extension/src/content/flow.js"), "utf8");
  const sandbox = { window: {}, document: { scripts: [], documentElement: { lang: "th", innerHTML: "" } }, location: { pathname: "/project/x" }, crypto: { randomUUID: () => "11111111-2222-4333-8444-555555555555" }, __BMK_TEST__: {}, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  return sandbox.__BMK_TEST__.flow;
}

test("cropRect ตรงกับที่หน้าเว็บส่งใน HAR (768×1376 → 9:16)", () => {
  const rect = cropRect({ width: 768, height: 1376 }, "portrait");
  assert.ok(Math.abs(rect[0] - 0.003875968992248069) < 1e-9);
  assert.equal(rect[1], 0);
  assert.ok(Math.abs(rect[2] - 0.9961240310077519) < 1e-9);
  assert.equal(rect[3], 1);
  assert.deepEqual(cropRect({ width: 720, height: 1280 }, "portrait"), [0, 0, 1, 1]);
  const wide = cropRect({ width: 1920, height: 1080 }, "portrait"); // ภาพแนวนอนใส่วิดีโอแนวตั้ง → ตัดซ้าย-ขวา
  assert.equal(wide[0], 0); assert.ok(wide[1] > 0.3 && wide[1] < 0.4); assert.equal(wide[2], 1);
});

test("imageSize อ่าน JPEG (SOF0) และ PNG (IHDR)", () => {
  const jpg = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]), // APP0 ยาว 4
    Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0x60, 0x03, 0x00]), // SOF0: height 1376 width 768
    Buffer.alloc(20),
  ]);
  assert.deepEqual(imageSize(jpg), { width: 768, height: 1376 });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 0x02, 0xd0, 0, 0, 0x05, 0x00]), Buffer.alloc(10)]);
  assert.deepEqual(imageSize(png), { width: 720, height: 1280 });
  assert.equal(imageSize(Buffer.from("not an image")), null);
});

test("buildSubmitPayload I2V ตรงโครง eb1hJf ใน HAR", () => {
  const { buildSubmitPayload } = loadFlowScript();
  const { rpcid, payload } = buildSubmitPayload({ mode: "i2v", prompt: "การ์ตูน3dวิ่งในบ้าน", model: "veo_3_1_i2v_lite_low_priority", aspect: "portrait", imageMediaId: "7a979ee1-5251-473d-9d7b-99cd057139a0", crop: [0.003875968992248069, 0, 0.9961240310077519, 1], projectId: "e4b39112-a8e6-4d57-9d17-1ed4e1d00cd3", recaptchaToken: "TOKEN" });
  assert.equal(rpcid, "eb1hJf");
  const req = payload[0][0];
  same(req[0], [null, null, [[["การ์ตูน3dวิ่งในบ้าน"]]]]);
  assert.equal(req[1], "veo_3_1_i2v_lite_low_priority");
  assert.equal(req[2], 1);
  assert.equal(req[3], null);
  same(req[4].slice(0, 5), [null, "7a979ee1-5251-473d-9d7b-99cd057139a0", null, null, null]);
  same(req[4][5], [0.003875968992248069, null, 0.9961240310077519, 1]); // 0 → null เหมือนหน้าเว็บ
  assert.equal(req[5].length, 6); assert.equal(req[5][4].length, 36); assert.equal(req[5][5].length, 36);
  same(payload[1], [null, 22, null, null, null, "e4b39112-a8e6-4d57-9d17-1ed4e1d00cd3", null, null, null, null, ["TOKEN", 1]]);
  assert.equal(payload[2][1], 2);
});

test("buildSubmitPayload R2V ตรงโครง MZZa6b ใน HAR", () => {
  const { buildSubmitPayload } = loadFlowScript();
  const { rpcid, payload } = buildSubmitPayload({ mode: "r2v", prompt: "p", model: "veo_3_1_r2v_lite_low_priority", aspect: "portrait", imageMediaId: "IMG", projectId: "P", recaptchaToken: "T" });
  assert.equal(rpcid, "MZZa6b");
  const req = payload[0][0];
  same(req[1], [[null, "IMG"]]);
  assert.equal(req[2], "veo_3_1_r2v_lite_low_priority");
  assert.equal(req[3], 1);
  assert.equal(req[4], null);
  assert.equal(req[5].length, 6);
});

test("parseBatch แกะ wrb.fr และ readItem อ่านสถานะ/URL จาก response จริง", () => {
  const { parseBatch, readItem } = loadFlowScript();
  const submitInner = JSON.stringify([null, 53, [["97dde0cb-0fb5-4dc5-ac5b-b1b76d6a8fc8", null, null, ["p", [1, 2], null, null, "7feb117e-cc2f-4157-848d-d2a79ea3eff3", "622CEF6B", [1, 2]], "e4b39112"]], [["7feb117e-cc2f-4157-848d-d2a79ea3eff3", "e4b39112", "97dde0cb", "CAE", null, [[1, 2], "p", null, null, null, null, [null], null, [6], 1], null, [[null, 291591], [null, null, [8]], ["7feb117e-cc2f-4157-848d-d2a79ea3eff3"]]]]]);
  const text = `)]}'\n\n973\n${JSON.stringify([["wrb.fr", "MZZa6b", submitInner, null, null, null, "generic"], ["di", 356]])}\n25\n[["e",4,null,null,142]]\n`;
  const parsed = parseBatch(text, "MZZa6b");
  assert.equal(parsed.error, "");
  assert.equal(parsed.data[2][0][3][4], "7feb117e-cc2f-4157-848d-d2a79ea3eff3");
  // สถานะระหว่างทาง
  const queued = readItem(parsed.data[3][0]);
  assert.equal(queued.mediaId, "7feb117e-cc2f-4157-848d-d2a79ea3eff3");
  assert.equal(queued.status, 6);
  assert.equal(queued.seconds, 8);
  assert.equal(queued.videoUrl, "");
  // error ช่วงแรก
  const notFound = readItem(["77a8", null, null, null, null, [null, null, null, null, null, null, null, null, [4, [null, "Media not found."], ["Media not found."]]]]);
  assert.equal(notFound.status, 4); assert.equal(notFound.error, "Media not found.");
  // เสร็จ (as29s) — มี URL วิดีโอ
  const done = readItem(["77a8", "e4b3", "cb0c", "CAE", null, [[1, 2], "p", null, null, null, null, [null], null, [3], 1, "https://flow-content.google/image/77a8?x=1", [], null, 2016974], null, [[null, 145207, null, null, null, null, null, "3D", "https://flow-content.google/video/77a8?Expires=1"], [null, null, [8]], ["77a8"]]]);
  assert.equal(done.status, 3);
  assert.equal(done.videoUrl, "https://flow-content.google/video/77a8?Expires=1");
  assert.equal(done.imageUrl, "https://flow-content.google/image/77a8?x=1");
  // error frame ของ batchexecute
  const er = parseBatch(`)]}'\n\n12\n[["er",null,null,null,null,400,null,null,null,3]]\n`, "MZZa6b");
  assert.match(er.error, /rpc error 400/);
});

test("parseBatch: rpc ที่ไม่มีข้อมูล (null) รายงานเป็น error ไม่ใช่ data", () => {
  const { parseBatch } = loadFlowScript();
  const r = parseBatch(`)]}'\n\n40\n[["wrb.fr","eb1hJf",null,null,null,[7],"generic"]]\n`, "eb1hJf");
  assert.equal(r.data, null);
  assert.match(r.error, /ไม่คืนข้อมูล/);
});

// ---- 17/9/2569 (Flow new priority.har): ภาพย้ายมา batchexecute — maseQ (อัปโหลด) / ogiZ0b (เจนภาพ NARWHAL ตอบ URL ทันที)
import { mediaMime } from "../server/flow-rpc.mjs";

test("buildUploadPayload ตรงโครง maseQ ใน HAR: [clientCtx, base64 ไม่มี data: prefix]", () => {
  const f = loadFlowScript();
  const p = f.buildUploadPayload({ projectId: "e9ee13b2-13dd-4d19-bd26-7f286d4d14d1", recaptchaToken: "TOKEN", base64: "data:image/png;base64,iVBORw0KGgo=" });
  same(p, [[null, 22, null, null, null, "e9ee13b2-13dd-4d19-bd26-7f286d4d14d1", null, null, null, null, ["TOKEN", 1]], "iVBORw0KGgo="]);
  assert.throws(() => f.buildUploadPayload({ projectId: "p", recaptchaToken: "", base64: "x" }), /reCAPTCHA/);
});

test("buildImagePayload ตรงโครง ogiZ0b ใน HAR (reference + seed + aspect 2 แนวตั้ง / 3 แนวนอน + clientCtx ซ้ำสองชั้น)", () => {
  const f = loadFlowScript();
  const { rpcid, payload, seed } = f.buildImagePayload({ prompt: "ลิงค์ใส่ชุดเกาะ", model: "NARWHAL", aspect: "portrait", referenceMediaIds: ["e2e41994-5c49-4772-b0be-39f60c7f53d9"], seed: 1433509006, projectId: "e9ee13b2-13dd-4d19-bd26-7f286d4d14d1", recaptchaToken: "TOKEN" });
  assert.equal(rpcid, "ogiZ0b");
  assert.equal(seed, 1433509006);
  const ctx = [null, 22, null, null, null, "e9ee13b2-13dd-4d19-bd26-7f286d4d14d1", null, null, null, null, ["TOKEN", 1]];
  const G = "11111111-2222-4333-8444-555555555555";
  same(payload, [null, [[null, null, [["e2e41994-5c49-4772-b0be-39f60c7f53d9", null, null, null, 1]], 1433509006, 2, "NARWHAL", null, ctx, [[["ลิงค์ใส่ชุดเกาะ"]]], null, null, null, G, G]], 1, ctx, [G]]);
  // แนวนอน = 3 (Flow new01.har → 1376×768), ไม่มี reference → null, ไม่ส่ง seed → สุ่ม
  const land = f.buildImagePayload({ prompt: "x", aspect: "landscape", projectId: "p", recaptchaToken: "T" });
  assert.equal(land.payload[1][0][4], 3);
  assert.equal(land.payload[1][0][2], null);
  assert.equal(land.payload[1][0][5], "NARWHAL");
  assert.ok(land.seed > 0);
  assert.equal(f.buildImagePayload({ prompt: "x", aspect: "threeFour", projectId: "p", recaptchaToken: "T" }).payload[1][0][4], 2);
});

test("readItem อ่าน imageUrl จาก response ogiZ0b จริง (URL มาทันที ไม่ต้อง poll)", () => {
  const f = loadFlowScript();
  const data = JSON.parse('[[["9ea4273c-d23b-4535-b81d-40e9763b06a1",null,"aefa6eb1-2af9-47ca-983d-0df8cd79c14a",null,null,null,[[null,1433509006,null,null,null,null,1,"\\"Link wearing armor\\"",29,null,null,"aefa6eb1-2af9-47ca-983d-0df8cd79c14a",null,"https://flow-content.google/image/9ea4273c-d23b-4535-b81d-40e9763b06a1?Expires\u003d1789635452\u0026KeyName\u003dlabs-flow-prod-cdn-key\u0026Signature\u003dq5g",2,[null,null,[["\\"Link wearing armor\\"",null,[[["ลิงค์ใส่ชุดเกาะ"]]]]],[[[null,1,"e2e41994-5c49-4772-b0be-39f60c7f53d9"]]]],null,"9ea4273c-d23b-4535-b81d-40e9763b06a1"],null,[768,1376]]]],[["aefa6eb1-2af9-47ca-983d-0df8cd79c14a",null,null,["\\"Link wearing armor\\"",[1789613854,144198000],null,null,"9ea4273c-d23b-4535-b81d-40e9763b06a1","353F8820-9DB0-4549-B0EE-A8CEDCD84DF2",[1789613882,903607000]],"e9ee13b2-13dd-4d19-bd26-7f286d4d14d1"]]]');
  const item = f.readItem(data[0][0]);
  assert.equal(item.mediaId, "9ea4273c-d23b-4535-b81d-40e9763b06a1");
  assert.match(item.imageUrl, /^https:\/\/flow-content\.google\/image\/9ea4273c-d23b-4535-b81d-40e9763b06a1\?Expires=1789635452&KeyName=labs-flow-prod-cdn-key/);
  assert.equal(item.videoUrl, "");
  // response maseQ: mediaId ที่ [0][0], ขนาดที่ [0][6][2]
  const up = JSON.parse('[["e2e41994-5c49-4772-b0be-39f60c7f53d9","e9ee13b2-13dd-4d19-bd26-7f286d4d14d1","d5186552-3695-46ee-8e3e-e73aa858a008","CAE",null,[[1789613834,58356000],null,null,null,null,null,[null,null,null,null,1],null,null,1,null,null,null,129059],[null,[null,null,null,null,0],[896,1200]]],["d5186552-3695-46ee-8e3e-e73aa858a008",null,null,["image.png",[1789613834,58356000],null,null,"e2e41994-5c49-4772-b0be-39f60c7f53d9"],"e9ee13b2-13dd-4d19-bd26-7f286d4d14d1"]]');
  assert.equal(up[0][0], "e2e41994-5c49-4772-b0be-39f60c7f53d9");
  assert.deepEqual(up[0][6][2], [896, 1200]);
  assert.equal(mediaMime(Buffer.from([0x89, 0x50, 0x4e, 0x47])), "image/png");
  assert.equal(mediaMime(Buffer.from([0xff, 0xd8, 0xff])), "image/jpeg");
});

test("buildCreateProjectPayload ตรงโครง jHPbke ใน HAR 17/9 (สร้างห้อง — tRPC ตอบ 404)", () => {
  const f = loadFlowScript();
  same(f.buildCreateProjectPayload({ title: "ก.ย. 17 - 09:57" }), ["projects/*", [null, ["ก.ย. 17 - 09:57"]], [null, 22]]);
  same(f.buildCreateProjectPayload({}), ["projects/*", [null, ["BMKODE STORY"]], [null, 22]]);
});
