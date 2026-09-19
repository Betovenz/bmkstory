// JSON store แบบ atomic write (เขียนไฟล์ชั่วคราวแล้ว rename) — แบบเดียวกับ ref2 store.mjs
//
// 15/9 และ 16/9/2569: เครื่องดับ/รีสตาร์ทกะทันหันหลัง rename แล้ว bmkode.json กลายเป็นไฟล์ขนาดเท่าเดิมแต่เป็น 0x00 ทั้งไฟล์
// (NTFS ยืนยัน metadata ของ rename ก่อน แต่ข้อมูลของไฟล์ชั่วคราวยังไม่ถูก flush) → โปรเจกต์/ตัวละคร/ตั้งค่าหายทั้งหมด 2 รอบ
// แก้: (1) fsync ไฟล์ชั่วคราวก่อน rename ให้ข้อมูลลงดิสก์จริง (2) เก็บไฟล์เดิมเป็น .bak ด้วย rename (ข้อมูลเก่าอยู่บนดิสก์แล้ว)
// (3) ตอนโหลด ถ้าไฟล์หลักอ่านไม่ได้ (รวมกรณีเป็น 0x00) ให้ใช้ .bak แทนก่อนจะยอมเริ่มใหม่
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export function newId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
}

export function nowIso() {
  return new Date().toISOString();
}

// เขียน text ลง file แบบทนเครื่องดับ: tmp → fsync → (file → file.bak) → (tmp → file)
export function writeFileDurable(file, text) {
  const tmp = `${file}.tmp`;
  const bak = `${file}.bak`;
  const fd = fs.openSync(tmp, "w");
  try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (fs.existsSync(file)) { try { fs.renameSync(file, bak); } catch { /* ไฟล์เดิมหายไปพอดี — ไม่เป็นไร */ } }
  fs.renameSync(tmp, file);
}

// อ่าน JSON จาก file; ถ้าอ่านไม่ได้ลอง file.bak — คืน { data, source } หรือ null ถ้าไม่มีอะไรใช้ได้
export function readJsonWithBackup(file) {
  const bak = `${file}.bak`;
  for (const [candidate, source] of [[file, "main"], [bak, "bak"]]) {
    if (!fs.existsSync(candidate)) continue;
    try { return { data: JSON.parse(fs.readFileSync(candidate, "utf8")), source }; } catch { /* ลองตัวถัดไป */ }
  }
  return null;
}

export class JsonStore {
  constructor(file, initial) {
    this.file = file;
    this.data = initial;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) || fs.existsSync(`${file}.bak`)) {
      const found = readJsonWithBackup(file);
      if (!found) {
        const backup = `${file}.corrupt-${Date.now()}`;
        if (fs.existsSync(file)) fs.copyFileSync(file, backup);
        console.warn(`[store] ${file} อ่านไม่ได้และไม่มี .bak ที่ใช้ได้ — สำรองไว้ที่ ${backup} แล้วเริ่มใหม่`);
      } else {
        this.data = { ...initial, ...found.data };
        if (found.source === "bak") {
          const backup = `${file}.corrupt-${Date.now()}`;
          if (fs.existsSync(file)) fs.copyFileSync(file, backup);
          console.warn(`[store] ${file} อ่านไม่ได้ — กู้จาก ${file}.bak แล้ว (ไฟล์เสียเก็บไว้ที่ ${backup})`);
          this.save();
        }
      }
    }
    this.timer = null;
  }

  save() {
    writeFileDurable(this.file, JSON.stringify(this.data, null, 2));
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
    const found = readJsonWithBackup(file);
    return found?.data || { conversationId: id, messages: [] };
  }

  write(id, doc) {
    writeFileDurable(this.fileFor(id), JSON.stringify(doc, null, 2));
  }

  remove(id) {
    const file = this.fileFor(id);
    for (const f of [file, `${file}.bak`]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}
