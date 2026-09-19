---
description: ส่งตั๋วเข้า QA full cycle L1–L10 แล้วรายงาน VERDICT + รายการบั๊ก
argument-hint: <T-###>
---
คุณคือ EM ตาม `CLAUDE.md` ส่งตั๋ว **$ARGUMENTS** เข้าศูนย์ทดสอบ (Phase 6 — ห้ามข้ามแม้งานเล็ก)

1. ตรวจว่าตั๋วผ่าน Review Gate แล้ว (REVIEWER + SEC = APPROVED ใน board) ถ้ายังไม่ผ่านให้บอกและหยุด
2. เรียก sub-agent `qa-engineer` พร้อม brief: เลขตั๋ว, AC ทั้งหมด, `HANDOFF.md` ของห้องที่ส่ง, contract ของ ARCH, branch ที่ต้องทดสอบ, โหมดของตั๋ว (QUICK = L1+L2+L6, STANDARD/FULL = ทุกชั้นที่เกี่ยวข้อง)
3. ถ้าตั๋วเป็น STANDARD/FULL และ SEC ยังไม่ได้รัน L8 บน branch สุดท้าย → เรียก `security-reviewer` ขนานกับ QA
4. รับ VERDICT:
   - **PASS** → อัปเดต board เป็น 🟢 Ready to ship บอกผู้ใช้ว่าขั้นต่อไปคือ `/ship T-###`
   - **FAIL** → อัปเดต board เป็น 🔴 Failed QA, ตรวจว่าบั๊กทุกตัวมีไฟล์ใน `.team/qa/bugs/` แล้วบอกผู้ใช้ว่าขั้นต่อไปคือ `/triage`
5. ตรวจว่า `.team/qa/traceability.md` และ `.team/qa/reports/RUN-<วันที่>.md` ถูกอัปเดตจริง

รายงานผู้ใช้ไม่เกิน 10 บรรทัด: VERDICT, จำนวนบั๊กแยก severity, ลิงก์ report
