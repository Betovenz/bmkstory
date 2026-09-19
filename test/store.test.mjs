// store.mjs: เขียนแบบทนเครื่องดับ + กู้จาก .bak เมื่อไฟล์หลักเป็น 0x00 (เหตุการณ์จริง 15/9 และ 16/9/2569)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { JsonStore, ChatStore, writeFileDurable, readJsonWithBackup } from "../server/store.mjs";

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "bmk-store-"));

test("writeFileDurable: เก็บไฟล์เดิมเป็น .bak และไม่ทิ้ง .tmp", () => {
  const dir = tmpDir(); const f = path.join(dir, "a.json");
  writeFileDurable(f, '{"v":1}');
  assert.equal(fs.readFileSync(f, "utf8"), '{"v":1}');
  assert.ok(!fs.existsSync(`${f}.bak`));
  writeFileDurable(f, '{"v":2}');
  assert.equal(fs.readFileSync(f, "utf8"), '{"v":2}');
  assert.equal(fs.readFileSync(`${f}.bak`, "utf8"), '{"v":1}');
  assert.ok(!fs.existsSync(`${f}.tmp`));
});

test("JsonStore: ไฟล์หลักเป็น 0x00 ทั้งไฟล์ → กู้จาก .bak, เก็บไฟล์เสียเป็น .corrupt-*, เขียนไฟล์หลักใหม่", () => {
  const dir = tmpDir(); const f = path.join(dir, "bmkode.json");
  const s1 = new JsonStore(f, { projects: [] });
  s1.data.projects.push({ id: "p1" }); s1.save();
  s1.data.projects.push({ id: "p2" }); s1.save();
  // จำลองเครื่องดับ: ไฟล์หลักขนาดเท่าเดิมแต่เป็นศูนย์ทั้งหมด
  fs.writeFileSync(f, Buffer.alloc(fs.statSync(f).size));
  const s2 = new JsonStore(f, { projects: [] });
  assert.deepEqual(s2.data.projects, [{ id: "p1" }]); // .bak = สถานะก่อน save ล่าสุด
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith("bmkode.json.corrupt-")));
  assert.deepEqual(JSON.parse(fs.readFileSync(f, "utf8")).projects, [{ id: "p1" }]);
});

test("JsonStore: ไม่มีทั้งไฟล์หลักและ .bak ที่ใช้ได้ → เริ่มใหม่ตาม initial", () => {
  const dir = tmpDir(); const f = path.join(dir, "x.json");
  fs.writeFileSync(f, "not json");
  const s = new JsonStore(f, { items: [1] });
  assert.deepEqual(s.data, { items: [1] });
});

test("ChatStore: read ใช้ .bak เมื่อไฟล์ห้องเสีย และ remove ลบ .bak ด้วย", () => {
  const dir = tmpDir(); const c = new ChatStore(dir);
  c.write("c_1", { conversationId: "c_1", messages: [1] });
  c.write("c_1", { conversationId: "c_1", messages: [1, 2] });
  fs.writeFileSync(path.join(dir, "c_1.json"), Buffer.alloc(10));
  assert.deepEqual(c.read("c_1").messages, [1]);
  assert.deepEqual(readJsonWithBackup(path.join(dir, "c_1.json")).source, "bak");
  c.remove("c_1");
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.deepEqual(c.read("c_1").messages, []);
});
