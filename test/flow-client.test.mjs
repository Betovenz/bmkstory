// เทสต์ flow-client ด้วย fetch ปลอม: ทุก request ยิงถูก URL/header/body ตามที่ยืนยันจาก ref1/ref2
import test from "node:test";
import assert from "node:assert/strict";
import * as flow from "../server/flow-client.mjs";

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const r = await handler(String(url), opts);
    const body = typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {});
    return { ok: (r.status || 200) < 400, status: r.status || 200, url: String(url), headers: new Headers(r.headers || {}), text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => Buffer.from(r.bytes || body), body: { cancel() {} } };
  };
  return calls;
}

test("session: cookie → access_token และลอง fallback url ถ้าตัวแรก 401", async () => {
  const calls = mockFetch(async (url) => url.includes("labs.google") ? { status: 401 } : { body: { access_token: "tok", user: { email: "a@b.c" } } });
  const s = await flow.getAccessToken("SID=x; __Secure-next-auth.session-token=y");
  assert.equal(s.accessToken, "tok");
  assert.equal(calls.length, 2);
  assert.match(calls[0].opts.headers.cookie, /session-token=y/);
});

test("createProject: tRPC body + projectId จาก deepFind", async () => {
  const calls = mockFetch(async () => ({ body: { result: { data: { json: { projectId: "p1" } } } } }));
  assert.equal(await flow.createProject("c=1", "ชื่อ"), "p1");
  assert.equal(calls[0].url, "https://labs.google/fx/api/trpc/project.createProject");
  assert.deepEqual(JSON.parse(calls[0].opts.body), { json: { projectTitle: "ชื่อ", toolName: "PINHOLE" } });
});

test("generateImage: endpoint ตาม projectId, NARWHAL, reference inputs, recaptcha ใน clientContext", async () => {
  const calls = mockFetch(async () => ({ body: { media: [{ name: "m1" }] } }));
  const r = await flow.generateImage({ accessToken: "t", projectId: "p1", recaptchaToken: "cap", prompt: "x", referenceMediaIds: ["ref1"], seed: 5 });
  assert.equal(r.pendingMediaName, "m1");
  assert.equal(calls[0].url, "https://aisandbox-pa.googleapis.com/v1/projects/p1/flowMedia:batchGenerateImages");
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.requests[0].imageModelName, "NARWHAL");
  assert.equal(body.requests[0].seed, 5);
  assert.deepEqual(body.requests[0].imageInputs, [{ imageInputType: "IMAGE_INPUT_TYPE_REFERENCE", name: "ref1" }]);
  assert.equal(body.clientContext.recaptchaContext.token, "cap");
  assert.match(calls[0].opts.headers.authorization, /^Bearer t$/);
});

test("submitR2V: referenceImages + videoModelKey + useV2ModelConfig", async () => {
  const calls = mockFetch(async () => ({ body: { media: [{ name: "v1" }], workflows: [{ workflowId: "w1" }] } }));
  const r = await flow.submitR2V({ accessToken: "t", projectId: "p1", recaptchaToken: "cap", prompt: "x", videoModel: "veo_3_1_r2v_lite_low_priority", referenceMediaIds: ["img1"] });
  assert.equal(r.pendingMediaName, "v1"); assert.equal(r.workflowId, "w1");
  assert.equal(calls[0].url, "https://aisandbox-pa.googleapis.com/v1/video:batchAsyncGenerateVideoReferenceImages");
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.useV2ModelConfig, true);
  assert.equal(body.requests[0].videoModelKey, "veo_3_1_r2v_lite_low_priority");
  assert.deepEqual(body.requests[0].referenceImages, [{ mediaId: "img1", imageUsageType: "IMAGE_USAGE_TYPE_ASSET" }]);
  assert.equal(body.mediaGenerationContext.audioFailurePreference, "BLOCK_SILENCED_VIDEOS");
});

test("pollStatus: FAILED → error definitive พร้อมเหตุผลจาก raiMediaFilteredReasons", async () => {
  mockFetch(async () => ({ body: { media: [{ mediaGenerationStatus: "MEDIA_GENERATION_STATUS_FAILED", raiMediaFilteredReasons: ["VIOLENCE"] }] } }));
  await assert.rejects(flow.pollStatus("t", "p1", "v1"), (e) => e.code === "MEDIA_GENERATION_STATUS_FAILED" && /VIOLENCE/.test(e.message));
});

test("403 recaptcha ถูกจำแนกแคบ ๆ", () => {
  assert.equal(flow.isRecaptchaRejection("HTTP 403: reCAPTCHA evaluation failed"), true);
  assert.equal(flow.isRecaptchaRejection("HTTP 403: permission denied"), false);
});

test("concat: inputVideos ความยาวเป็น ns และ poll จน mediaGenerationId", async () => {
  let n = 0;
  const calls = mockFetch(async (url) => {
    if (url.endsWith(":runVideoFxConcatenation")) return { body: { name: "op1" } };
    if (url.endsWith(":runVideoFxCheckConcatenationStatus")) { n += 1; return { body: n < 2 ? { status: "RUNNING" } : { mediaGenerationId: "final1" } }; }
    if (url.includes("getMediaUrlRedirect")) return { status: 302, headers: { location: "https://flow-content.google/x.mp4" } };
    throw new Error("unexpected " + url);
  });
  const r = await flow.concatenateVideos({ accessToken: "t", cookieHeader: "c=1", clips: [{ mediaId: "a", seconds: 8 }, { mediaId: "b", seconds: 8 }] });
  assert.equal(r.url, "https://flow-content.google/x.mp4");
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.inputVideos[0].length, "8000000000");
  assert.equal(body.inputVideos[1].endTimeOffset, "8s");
});

test("mediaExtension ตรวจ magic bytes", () => {
  assert.equal(flow.mediaExtension("image", "image/jpeg", Buffer.from([255, 216, 255, 0])), ".jpg");
  assert.throws(() => flow.mediaExtension("video", "video/mp4", Buffer.from("not-an-mp4-at-all")));
});
