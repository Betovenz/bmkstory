// JSON store แบบ atomic write (เขียนไฟล์ชั่วคราวแล้ว rename) — แบบเดียวกับ ref2 store.mjs
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export function newId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export class JsonStore {
  constructor(file, initial) {
    this.file = file;
    this.data = initial;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) {
      try {
        this.data = { ...initial, ...JSON.parse(fs.readFileSync(file, "utf8")) };
      } catch (error) {
        const backup = `${file}.corrupt-${Date.now()}`;
        fs.copyFileSync(file, backup);
        console.warn(`[store] ${file} อ่านไม่ได้ (${error.message}) — สำรองไว้ที่ ${backup} แล้วเริ่มใหม่`);
      }
    }
    this.timer = null;
  }

  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  // รวมการเขียนหลายครั้งติดกันเป็นครั้งเดียว
  saveSoon() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.save(); }, 50);
    this.timer.unref?.();
  }
}

// ห้องแชท: 1 ไฟล์ต่อห้อง (ข้อความอาจยาว ไม่ต้องโหลดทุกห้องตอนเริ่ม)
export class ChatStore {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }

  fileFor(id) {
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) throw new Error("conversationId ไม่ถูกต้อง");
    return path.join(this.dir, `${id}.json`);
  }

  read(id) {
    const file = this.fileFor(id);
    if (!fs.existsSync(file)) return { conversationId: id, messages: [] };
    try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { conversationId: id, messages: [] }; }
  }

  write(id, doc) {
    const file = this.fileFor(id);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2));
    fs.renameSync(tmp, file);
  }

  remove(id) {
    const file = this.fileFor(id);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}
