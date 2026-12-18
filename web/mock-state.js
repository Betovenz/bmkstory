// fixture สำหรับดูหน้าจอโดยไม่ต่อ bridge: เปิด /?mock=1
// สถานะ provider ในนี้เป็นของปลอมทั้งหมด (ok/limited/offline ตั้งได้ด้วย &gemini=limited)
(function () {
  const q = new URLSearchParams(location.search);
  const gem = q.get("gemini") || "ok";
  const now = () => new Date().toISOString();
  const ago = (s) => new Date(Date.now() - s * 1000).toISOString();
  const plan = {
    logline: "ปลาหมึกน้อยตามหาเมืองเรืองแสงใต้ทะเล โดยมีเต่าแก่ชี้ทาง", kind: "viral",
    characters: [{ name: "ปลาหมึกน้อย", look: "ปลาหมึกสีชมพูตัวเล็ก ตากลมโต", voice: "เสียงหญิง 01" }, { name: "เต่าแก่", look: "เต่าทะเลแก่ กระดองมีตะไคร่", voice: "เสียงชาย 03" }],
    structure: [{ label: "Hook", shots: [1] }, { label: "Act 1", shots: [2, 3] }, { label: "Climax", shots: [4] }],
    shots: [
      { n: 1, sec: 8, visual: "แสงส่องจากผิวน้ำลงมากระทบแนวปะการัง ปลาหมึกน้อยสีชมพูโผล่จากซอกหิน", motion: "กล้องแพนลงช้า ๆ จากผิวน้ำถึงซอกหิน", dialogue: "คุณเคยสงสัยไหม ว่าใต้ทะเลลึกลงไป มีใครซ่อนอยู่บ้าง", characters: ["ปลาหมึกน้อย"], scene: "" },
      { n: 2, sec: 8, visual: "ปลาหมึกน้อยเจอเต่าทะเลแก่นอนอยู่ใต้ซากเรือไม้ผุ", motion: "กล้องติดตามด้านข้าง โคลสอัพสายตาทั้งคู่", dialogue: "คุณเต่า คุณรู้ไหมว่าเมืองเรืองแสงที่ทุกคนเล่าถึง มันมีอยู่จริงหรือเปล่า ฉันอยากไปเห็นสักครั้ง อยากไปจริง ๆ นะ", characters: ["ปลาหมึกน้อย", "เต่าแก่"], scene: "ซีน A" },
      { n: 3, sec: 8, visual: "เต่าแก่ชี้ครีบไปยังแสงสีฟ้าอมเขียวที่ลอดออกจากปากถ้ำ", motion: "ดอลลี่เข้าหาปากถ้ำ แสงสว่างขึ้นเรื่อย ๆ", dialogue: "ตามแสงนั้นไป แล้วเจ้าจะพบคำตอบ", characters: ["ปลาหมึกน้อย", "เต่าแก่"], scene: "ซีน A" },
      { n: 4, sec: 8, visual: "ปลาหมึกน้อยว่ายเข้าถ้ำ เผยเมืองใต้น้ำเรืองแสงทั้งเมือง", motion: "เครนอัพเปิดเผยเมืองเต็มเฟรม", dialogue: "", characters: ["ปลาหมึกน้อย"], scene: "" },
    ],
  };
  const shots = plan.shots.map((s, i) => ({ id: `sh_${i + 1}`, ...s, status: i === 3 ? "done" : "draft", ...(i === 3 ? { image: { url: "", ms: 38000, status: "done" }, video: { url: "mock://clip", ms: 52000, status: "done" } } : {}) }));
  const filmShots = Array.from({ length: 38 }, (_, i) => ({ id: `fs_${i + 1}`, n: i + 1, sec: 8, visual: `ฉาก ${i + 1}`, motion: "", dialogue: "", characters: ["นักดับเพลิง"], scene: `ซีน ${Math.ceil((i + 1) / 4)}`, status: i < 11 ? "done" : i === 11 ? "failed" : i === 12 ? "video" : i === 13 ? "image" : "queued", ...(i < 11 ? { image: { ms: 38000 + i * 900, status: "done" }, video: { ms: 52000 - i * 500, status: "done" } } : {}), ...(i === 11 ? { image: { ms: 41000, status: "done" }, video: { status: "failed" }, error: "raiMediaFilteredReasons=VIOLENCE_GRAPHIC · videoPrompt ถูกกรองโดย Flow" } : {}), ...(i === 12 ? { image: { ms: 41000, status: "done" }, video: { status: "running", stage: "poll…", ms: 27000 } } : {}), ...(i === 13 ? { image: { status: "running", stage: "mint captcha…", ms: 9000 } } : {}) }));
  const projects = [
    { id: "prj_1", orderNo: "0142", title: "ปลาหมึกจิ๋ว EP.1", kind: "viral", platform: "tiktok", aspect: "9:16", targetSeconds: 30, shotSeconds: 8, shotCount: 4, videoFamily: "veo_free", imageStyle: "3D Pixar", tone: "น่ารัก", characters: plan.characters.map((c) => ({ characterId: null, ...c })), world: "แนวปะการังใต้ทะเลลึก", synopsis: "ปลาหมึกน้อยได้ยินเรื่องเล่าถึงเมืองเรืองแสงใต้ทะเล", status: "storyboard", conversationIds: ["c_proj1"], planVersion: 3, plan, shots, final: null, createdAt: ago(7200), updatedAt: ago(60) },
    { id: "prj_2", orderNo: "0143", title: "ตำนานนักดับเพลิง", kind: "film", platform: "youtube", aspect: "16:9", targetSeconds: 300, shotSeconds: 8, shotCount: 38, videoFamily: "veo_lite", imageStyle: "Photoreal", tone: "ดราม่า", characters: [{ name: "นักดับเพลิง" }], status: "generating", conversationIds: [], planVersion: 1, plan: { logline: "นักดับเพลิงหนุ่มกับคืนที่ยาวที่สุด", structure: [] }, shots: filmShots, final: null, runtime: { rooms: 2, retries: 1, roomNote: "สลับใหม่ที่ช็อต 3 · session หมดอายุ" }, createdAt: ago(86400), updatedAt: ago(30) },
    { id: "prj_3", orderNo: "0139", title: "ครูสมศรีสอนคณิต EP.3", kind: "series", platform: "tiktok", aspect: "9:16", targetSeconds: 120, shotSeconds: 8, shotCount: 15, videoFamily: "veo_free", imageStyle: "Anime", tone: "ตลก", characters: [{ name: "ครูสมศรี" }], status: "done", conversationIds: [], planVersion: 2, plan: { logline: "ครูสมศรีสอนเศษส่วนด้วยพิซซ่า", structure: [] }, shots: Array.from({ length: 15 }, (_, i) => ({ id: `ks_${i + 1}`, n: i + 1, sec: 8, visual: `ฉาก ${i + 1}`, motion: "", dialogue: "", characters: ["ครูสมศรี"], scene: "", status: "done", image: { ms: 36000, status: "done" }, video: { url: "mock://clip", ms: 50000, status: "done" } })), final: { url: "mock://final", durationSeconds: 120, thumbUrl: "", hasAudio: true, method: "mock" }, createdAt: ago(172800), updatedAt: now() },
  ];
  const chatSample = {
    c_1: [
      { id: "m1", role: "user", text: "ช่วยฉันวางแผนการสร้างสตอรี่", at: ago(3000) },
      { id: "m2", role: "assistant", text: "### วางแผนการสร้างสตอรี่ (Storytelling)\n**1. กำหนดเป้าหมาย**\n- ใครดู · ดูที่ไหน · อยากให้รู้สึกอะไรใน 3 วิแรก\n\n**2. โครงเรื่อง 4 ช่วง**\n- Hook → Setup → Turn → Payoff แต่ละช่วง 1 ช็อต", at: ago(2990) },
      { id: "m3", role: "user", text: "สตอรี่คือปลาหมึกผจญภัยในโลกทะเล", at: ago(2000), attachments: [{ name: "frame-0m5s.jpg" }] },
      { id: "m4", role: "assistant", text: "นี่คือแผนการสร้างสตอรี่ 4 ช็อต ช็อตละ 8 วิ รวม 32 วิ ตัวละครหลัก 1 ตัว\n\n```json\n" + JSON.stringify(plan, null, 2) + "\n```", at: ago(1990) },
    ],
    c_proj1: [
      { id: "p1", role: "user", text: "สร้างแผนเรื่อง Viral 9:16 ยาว 32 วิ (4 ช็อต × 8 วิ) สไตล์ 3D Pixar ตัวละคร: ปลาหมึกน้อย … ตอบเป็น JSON ตาม schema", at: ago(5000), fromBrief: true },
      { id: "p2", role: "assistant", text: "**แผน v1**\nHook: ปลาหมึกน้อยโผล่จากซอกหินใต้แสงริ้ว · Act 1: พบเต่าแก่ที่ซากเรือ · Climax: เมืองเรืองแสงในถ้ำ", at: ago(4990) },
      { id: "p3", role: "user", text: "ทำใหม่ให้น่ารัก 3d pixar และเพิ่มเต่าเป็นตัวประกอบ", at: ago(4000) },
      { id: "p4", role: "assistant", text: "**แผน v3**\nปรับโทนน่ารัก เพิ่มเต่าแก่ในช็อต 2–3 บทพูดช็อต 2 ยาวขึ้น\n\n```json\n" + JSON.stringify(plan, null, 2) + "\n```", at: ago(3990) },
    ],
  };
  const gemini = { ok: { tabReady: true, signedIn: true, limited: false, quotaNote: "โควตาเหลือ 41 ข้อความ" }, limited: { tabReady: true, signedIn: true, limited: true, limitResetAt: new Date(Date.now() + 8040000).toISOString() }, offline: { tabReady: false, signedIn: false, limited: false } }[gem] || { tabReady: true, signedIn: true, limited: false };
  const state = {
    bridge: { version: "0.1.0", port: 26262, mediaDir: "C:/Users/Blue/Documents/BMKODE STORY", dataDir: "./data" },
    extension: { connected: true, version: "1.2.0", compatible: true, missing: [] },
    flow: { sessionState: "authenticated", credits: Number(q.get("credits") || 900), tier: "Pro", checkedAt: ago(14) },
    gemini,
    settings: { theme: "dark", mediaDir: "C:/Users/Blue/Documents/BMKODE STORY", concurrency: 4, videoFamily: "veo_free", audioFailurePreference: "BLOCK_SILENCED_VIDEOS", dailyGoal: 20 },
    projects,
    characters: [
      { id: "chr_1", name: "ปลาหมึกน้อย", look: "ปลาหมึกสีชมพูตัวเล็ก", style: "3D Pixar", voice: "เสียงหญิง 01" },
      { id: "chr_2", name: "เต่าแก่", look: "เต่าทะเลแก่", style: "3D Pixar", voice: "เสียงชาย 03" },
      { id: "chr_3", name: "นักดับเพลิง", look: "ชายไทยวัย 30", style: "Photoreal", voice: "เสียงชาย 02" },
      { id: "chr_4", name: "ครูสมศรี", look: "ครูหญิงวัยกลางคน", style: "Anime", voice: "เสียงหญิง 02" },
    ],
    chats: [
      { conversationId: "c_1", title: "ไอเดียการ์ตูนทะเล", projectId: null, icon: "water", lastMessage: "นี่คือแผนการสร้างสตอรี่ 4 ช็อต…", lastMessageAt: ago(1990), messageCount: 4 },
      { conversationId: "c_2", title: "ปลาหมึกน้อย", projectId: null, icon: "pets", lastMessage: "ลองเปลี่ยนตอนจบเป็นเจอเพื่อน", lastMessageAt: ago(90000), messageCount: 6 },
      { conversationId: "c_3", title: "บทนักดับเพลิง", projectId: null, icon: "local_fire_department", lastMessage: "สรุปเป็น JSON แผนเรื่อง", lastMessageAt: ago(180000), messageCount: 9 },
      { conversationId: "c_proj1", title: "แผน: ปลาหมึกจิ๋ว EP.1", projectId: "prj_1", icon: "map", lastMessage: "แผน v3 · JSON ผ่าน", lastMessageAt: ago(3990), messageCount: 4 },
    ],
    quickPrompts: [
      { id: "qp_viral", label: "ช่วยคิดไอเดียไวรัล", text: "ช่วยคิดไอเดียคลิปไวรัล 5 ไอเดีย" },
      { id: "qp_drama", label: "เขียนบทละคร", text: "ช่วยเขียนบทละครสั้น" },
      { id: "qp_json", label: "สรุปเป็น JSON แผนเรื่อง", text: "สรุปเป็น JSON แผนเรื่อง" },
    ],
    queue: { running: true, lanes: 4, items: [projects[1], projects[0]].map((p) => ({ projectId: p.id, title: p.title, status: p.status === "storyboard" ? "queued" : p.status, total: p.shots.length, done: p.shots.filter((s) => s.status === "done").length, shots: p.shots.map((s) => ({ id: s.id, n: s.n, status: s.status, image: s.image || null, video: s.video || null, error: s.error || null })), rooms: p.runtime?.rooms || 1, retries: p.runtime?.retries || 0, roomNote: p.runtime?.roomNote || "" })) },
    stats: { doneToday: 12, creditsUsedToday: 48, generatingShots: 3 },
    logs: [
      { id: "l1", at: ago(3), level: "info", channel: "general", message: "ช็อต 3 · เริ่มเจนภาพ storyboard (NARWHAL 9:16)", meta: { type: "job.progress" } },
      { id: "l2", at: ago(14), level: "info", channel: "general", message: "ช็อต 2 · ภาพเสร็จ 41s → เริ่มวิดีโอ Veo Lite", meta: { type: "job.progress" } },
      { id: "l3", at: ago(35), level: "warn", channel: "general", message: "สลับห้อง Flow ใหม่ (session หมดอายุ) retry 1/10" },
      { id: "l4", at: ago(80), level: "error", channel: "general", message: "ตำนานนักดับเพลิง ช็อต 12 · raiMediaFilteredReasons=VIOLENCE_GRAPHIC" },
      { id: "l5", at: ago(2), level: "debug", channel: "dev", message: "POST flow.google.com/…/batchGenerateImages", meta: { ok: true, ms: 412 } },
      { id: "l6", at: ago(36), level: "debug", channel: "dev", message: "POST video:batchAsyncGenerateVideoReferenceImages → 401 session_expired", meta: { ok: false, ms: 96 } },
    ],
  };
  window.BMK_MOCK = {
    state: () => JSON.parse(JSON.stringify(state)),
    apply(S, type, data, ctx) {
      const st = S.state;
      const p = st.projects.find((x) => x.id === data.projectId);
      const renumber = () => p.shots.forEach((s, i) => { s.n = i + 1; });
      switch (type) {
        case "chat.open": S.chatMessages[data.conversationId] = chatSample[data.conversationId] || []; ctx.render(); return;
        case "chat.new": { const id = `c_new_${Date.now()}`; st.chats.unshift({ conversationId: id, title: "ห้องใหม่", projectId: data.projectId || null, icon: "forum", lastMessage: "", lastMessageAt: now(), messageCount: 0 }); if (data.projectId && p) p.conversationIds.push(id); S.chatMessages[id] = []; ctx.onMessage("chat.created", { conversationId: id, projectId: data.projectId || null }); return; }
        case "chat.send": { const list = S.chatMessages[data.conversationId] || (S.chatMessages[data.conversationId] = []); list.push({ id: `m_${Date.now()}`, role: "user", text: data.text, at: now(), fromBrief: data.fromBrief }); const mid = `a_${Date.now()}`; const full = "รับทราบครับ (คำตอบจำลองในโหมด mock)\n\n```json\n" + JSON.stringify(plan, null, 2) + "\n```"; let i = 0; S.typing = data.conversationId; const tick = () => { i += 40; ctx.onMessage("chat.chunk", { conversationId: data.conversationId, messageId: mid, text: full.slice(0, i) }); if (i < full.length) setTimeout(tick, 30); else { const m = list.find((x) => x.id === mid); if (m) m.streaming = false; ctx.onMessage("chat.done", {}); } }; setTimeout(tick, 400); ctx.render(); return; }
        case "chat.rename": { const m = st.chats.find((c) => c.conversationId === data.conversationId); if (m) m.title = data.title; ctx.render(); return; }
        case "chat.delete": st.chats = st.chats.filter((c) => c.conversationId !== data.conversationId); ctx.render(); return;
        case "settings.update": Object.assign(st.settings, data); if (data.concurrency) st.queue.lanes = data.concurrency; ctx.render(); return;
        case "shot.update": { const s = p?.shots.find((x) => x.id === data.shotId); if (s) Object.assign(s, data, { projectId: undefined, shotId: undefined }); ctx.render(); return; }
        case "shot.add": p.shots.push({ id: `sh_${Date.now()}`, n: 0, sec: 8, visual: "", motion: "", dialogue: "", characters: [], scene: "", status: "draft" }); renumber(); ctx.render(); return;
        case "shot.remove": p.shots = p.shots.filter((s) => s.id !== data.shotId); renumber(); ctx.render(); return;
        case "shot.move": { const i = p.shots.findIndex((s) => s.id === data.shotId); const t = i + (data.direction === "up" ? -1 : 1); if (i < 0 || t < 0 || t >= p.shots.length) return; const [it] = p.shots.splice(i, 1); p.shots.splice(t, 0, it); renumber(); ctx.render(); return; }
        case "project.update": if (p) Object.assign(p, data); ctx.render(); return;
        case "project.create": { const id = `prj_${Date.now()}`; const np = { id, orderNo: "0144", status: data.plan ? "storyboard" : "brief", conversationIds: data.conversationId ? [data.conversationId] : [], planVersion: data.plan ? 1 : 0, plan: data.plan ? { logline: data.plan.logline, structure: data.plan.structure } : null, shots: (data.plan?.shots || []).map((s, i) => ({ id: `n_${i}`, ...s, status: "draft" })), final: null, createdAt: now(), updatedAt: now(), ...data }; delete np.plan?.shots; st.projects.unshift(np); if (data.conversationId) { const m = st.chats.find((c) => c.conversationId === data.conversationId); if (m) m.projectId = id; } ctx.onMessage("project.created", { projectId: id }); ctx.render(); return; }
        case "plan.apply": { p.plan = { logline: data.plan.logline, structure: data.plan.structure }; p.planVersion += 1; p.shots = data.plan.shots.map((s, i) => ({ id: `ap_${i}_${Date.now()}`, ...s, status: "draft" })); p.status = "storyboard"; ctx.render(); return; }
        case "character.save": { let c = st.characters.find((x) => x.id === data.id); if (!c) { c = { id: `chr_${Date.now()}` }; st.characters.push(c); } Object.assign(c, data, { id: c.id }); ctx.render(); return; }
        case "character.delete": st.characters = st.characters.filter((x) => x.id !== data.id); ctx.render(); return;
        case "queue.submit": p.status = "queued"; ctx.render(); return;
        case "queue.cancel": if (p) p.status = "storyboard"; st.queue.items = st.queue.items.filter((i) => i.projectId !== data.projectId); ctx.render(); return;
        case "ui.hello": return;
        default: ctx.toast(`mock: ${type} (ไม่มีผลจริง)`); return;
      }
    },
  };
})();
