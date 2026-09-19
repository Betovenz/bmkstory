// ประกอบคลิปด้วย ffmpeg — normalize ทุกคลิป (ขนาด/fps/พิกเซล/เสียง) → concat → H.264/AAC faststart
// เสียง: คงเสียงพูดของทุกคลิป; คลิปที่ไม่มีเสียงใส่ silence ให้ (ไม่งั้น concat ล้ม); เพลงประกอบ (optional) mix เบา ๆ ใต้เสียงพูด
// engine: 1) media-core (ffmpeg.wasm @ffmpeg/core 0.12 — tools/media-core, ไม่ต้องติดตั้งอะไร)  2) ffmpeg.exe ในเครื่องถ้าตั้ง path ไว้
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MEDIA_CORE_JS = path.join(ROOT, "tools", "media-core", "media-core.js");
const MEDIA_CORE_WASM = path.join(ROOT, "tools", "media-core", "media-core.wasm");
const SIZES = { "9:16": [720, 1280], "16:9": [1280, 720], "1:1": [1080, 1080] };

let corePromise = null;
async function loadCore() {
  if (!corePromise) {
    corePromise = import(pathToFileURL(MEDIA_CORE_JS).href).then((mod) => {
      const payload = Buffer.from(JSON.stringify({ wasmURL: MEDIA_CORE_WASM, workerURL: "" })).toString("base64");
      return mod.default({ mainScriptUrlOrBlob: `${MEDIA_CORE_JS}#${payload}` });
    });
  }
  return corePromise;
}

export function engines(settings = {}) {
  const out = [];
  if (fs.existsSync(MEDIA_CORE_JS) && fs.existsSync(MEDIA_CORE_WASM)) out.push({ id: "wasm", label: "ffmpeg (ในตัว)", available: true });
  const bin = settings.ffmpegPath || "";
  if (bin && fs.existsSync(bin)) out.push({ id: "binary", label: `ffmpeg.exe (${bin})`, available: true });
  return out;
}

// ---------------------------------------------------------------- probe
function parseStreams(log) {
  const video = /Stream #\d+:\d+[^\n]*Video:\s*([^,\s]+)[^\n]*?(\d{2,5})x(\d{2,5})/i.exec(log);
  const audio = /Stream #\d+:\d+[^\n]*Audio:\s*([^,\s]+)/i.exec(log);
  const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  return {
    hasVideo: !!video, hasAudio: !!audio,
    videoCodec: video?.[1]?.toLowerCase() || "", audioCodec: audio?.[1]?.toLowerCase() || "",
    width: video ? Number(video[2]) : 0, height: video ? Number(video[3]) : 0,
    durationSeconds: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : null,
  };
}

function probeWasm(core, name) {
  const messages = [];
  core.setLogger(({ message }) => messages.push(String(message || "")));
  core.setTimeout(60_000);
  core.exec("-i", name, "-f", "null", "-");
  core.reset();
  core.setLogger(() => {});
  return parseStreams(messages.join("\n"));
}

async function probeBinary(bin, file) {
  const log = await runBinary(bin, ["-i", file, "-f", "null", "-"], true);
  return parseStreams(log);
}

function runBinary(bin, args, ignoreExit = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ["-nostdin", "-y", ...args], { windowsHide: true });
    let log = "";
    child.stderr.on("data", (d) => { log += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 || ignoreExit) ? resolve(log) : reject(new Error(`ffmpeg exited ${code}: ${log.slice(-800)}`)));
  });
}

// ---------------------------------------------------------------- filter graph (ใช้ร่วมกันทั้ง wasm และ binary)
const HEAD_TRIM = 0.25; // วินาทีแรกของคลิป I2V เป็นเฟดจากภาพนิ่ง (ตัวละครโปร่งแสง) → ตัดทิ้ง
function buildGraph({ inputs, streams, durations, size, music, musicVolume }) {
  const [w, h] = size;
  const filters = inputs.map((_, i) => {
    const d = durations[i];
    const v = `[${i}:v:0]trim=start=${HEAD_TRIM}:end=${d},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p[v${i}]`;
    const a = streams[i].hasAudio
      ? `[${i}:a:0]atrim=start=${HEAD_TRIM}:end=${d},asetpts=PTS-STARTPTS,aresample=async=1:first_pts=0,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a${i}]`
      : `anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${Math.max(0.1, d - HEAD_TRIM)},asetpts=PTS-STARTPTS[a${i}]`;
    return `${v};${a}`;
  });
  const joins = inputs.map((_, i) => `[v${i}][a${i}]`).join("");
  const total = durations.reduce((s, d) => s + Math.max(0.1, d - HEAD_TRIM), 0);
  let graph = `${filters.join(";")};${joins}concat=n=${inputs.length}:v=1:a=1[outv][speech]`;
  let audioOut = "[speech]";
  if (music) {
    // เพลงประกอบ: loop ให้ยาวพอ ตัดเท่าคลิป fade out ท้าย ผสมใต้เสียงพูด (เสียงพูดดังกว่า)
    const mi = inputs.length;
    graph += `;[${mi}:a:0]aloop=loop=-1:size=2e+09,atrim=duration=${total},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=${musicVolume},afade=t=out:st=${Math.max(0, total - 2)}:d=2[music];[speech][music]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[outa]`;
    audioOut = "[outa]";
  }
  const args = ["-filter_complex", graph, "-map", "[outv]", "-map", audioOut, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-movflags", "+faststart"];
  return { graph, args, total };
}

/**
 * ประกอบคลิป
 * @param {{ clips: {file:string, seconds:number}[], output:string, aspect?: "9:16"|"16:9"|"1:1", music?: {file:string, volume?:number}|null, engine?: "wasm"|"binary", ffmpegPath?: string, onLog?: (s:string)=>void }} opts
 */
export async function mergeClips(opts) {
  const { clips, output, aspect = "9:16", music = null, onLog } = opts;
  if (!clips?.length) throw new Error("ไม่มีคลิปให้ประกอบ");
  for (const c of clips) if (!c.file || !fs.existsSync(c.file)) throw new Error(`ไม่พบไฟล์คลิป ${c.file}`);
  const size = SIZES[aspect] || SIZES["9:16"];
  const musicVolume = Math.min(1, Math.max(0, Number(music?.volume ?? 0.18)));
  const engine = opts.engine || (opts.ffmpegPath && fs.existsSync(opts.ffmpegPath) ? "binary" : "wasm");
  if (engine === "binary") return mergeWithBinary({ ...opts, size, musicVolume });
  if (!fs.existsSync(MEDIA_CORE_JS)) throw new Error("ไม่พบ ffmpeg (tools/media-core) และไม่ได้ตั้ง ffmpeg.exe");
  // .wasm (32 MB) ถูก gitignore — เครื่องใหม่/clone ใหม่ต้องคัดลอกมาเอง ไม่งั้น ENOENT จาก emscripten อ่านไม่รู้เรื่อง
  if (!fs.existsSync(MEDIA_CORE_WASM)) throw new Error(`ไม่พบ ${MEDIA_CORE_WASM} — คัดลอก media-core.wasm จาก "BMKODE/Project 01/ref/AutoGT/lib/media-core/" มาวาง หรือตั้ง path ffmpeg.exe ในตั้งค่า`);
  const core = await loadCore();
  const work = `/bmk-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  core.FS.mkdir(work);
  const inputs = [];
  try {
    const streams = []; const durations = [];
    clips.forEach((c, i) => {
      const name = `${work}/in-${i}.mp4`;
      core.FS.writeFile(name, new Uint8Array(fs.readFileSync(c.file)));
      inputs.push(name);
      const st = probeWasm(core, name);
      if (!st.hasVideo) throw new Error(`คลิป ${i + 1} ไม่มี video stream`);
      streams.push(st);
      durations.push(Math.max(0.5, Number(c.seconds) || st.durationSeconds || 8));
    });
    let musicName = null;
    if (music?.file && fs.existsSync(music.file)) { musicName = `${work}/music${path.extname(music.file) || ".mp3"}`; core.FS.writeFile(musicName, new Uint8Array(fs.readFileSync(music.file))); }
    const { args, total } = buildGraph({ inputs, streams, durations, size, music: !!musicName, musicVolume });
    const out = `${work}/final.mp4`;
    const log = [];
    core.setLogger(({ message }) => { log.push(String(message || "")); onLog?.(String(message || "")); });
    core.setTimeout(20 * 60_000);
    const inArgs = inputs.flatMap((n) => ["-i", n]);
    if (musicName) inArgs.push("-i", musicName);
    core.exec(...inArgs, ...args, out);
    const code = core.ret; core.reset(); core.setLogger(() => {});
    if (code !== 0) throw new Error(`ffmpeg ล้มเหลว (code ${code}): ${log.filter(Boolean).slice(-6).join(" | ").slice(0, 600)}`);
    const result = probeWasm(core, out);
    if (result.videoCodec !== "h264" || result.audioCodec !== "aac") throw new Error(`ไฟล์ที่ได้ไม่ใช่ H.264/AAC (${result.videoCodec}/${result.audioCodec})`);
    const bytes = Buffer.from(core.FS.readFile(out));
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, bytes);
    try { core.FS.unlink(out); } catch { /* ignore */ }
    if (musicName) { try { core.FS.unlink(musicName); } catch { /* ignore */ } }
    return { file: output, bytes: bytes.length, durationSeconds: result.durationSeconds || total, expectedSeconds: total, width: result.width, height: result.height, hasAudio: result.hasAudio, silentInputs: streams.filter((s) => !s.hasAudio).length, engine: "wasm", music: !!musicName };
  } catch (error) {
    corePromise = null; // wasm trap ทำให้ memory เสีย — โหลดใหม่ครั้งถัดไป
    throw error;
  } finally {
    for (const n of inputs) { try { core.FS.unlink(n); } catch { /* ignore */ } }
    try { core.FS.rmdir(work); } catch { /* ignore */ }
  }
}

async function mergeWithBinary({ clips, output, size, music, musicVolume, ffmpegPath }) {
  const streams = []; const durations = [];
  for (const [i, c] of clips.entries()) {
    const st = await probeBinary(ffmpegPath, c.file);
    if (!st.hasVideo) throw new Error(`คลิป ${i + 1} ไม่มี video stream`);
    streams.push(st); durations.push(Math.max(0.5, Number(c.seconds) || st.durationSeconds || 8));
  }
  const hasMusic = !!(music?.file && fs.existsSync(music.file));
  const { args, total } = buildGraph({ inputs: clips, streams, durations, size, music: hasMusic, musicVolume });
  const inArgs = clips.flatMap((c) => ["-i", c.file]);
  if (hasMusic) inArgs.push("-i", music.file);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await runBinary(ffmpegPath, [...inArgs, ...args, output]);
  const result = await probeBinary(ffmpegPath, output);
  return { file: output, bytes: fs.statSync(output).size, durationSeconds: result.durationSeconds || total, expectedSeconds: total, width: result.width, height: result.height, hasAudio: result.hasAudio, silentInputs: streams.filter((s) => !s.hasAudio).length, engine: "binary", music: hasMusic };
}

// ---------------------------------------------------------------- ซับไตเติล (.srt) จากบทพูดของช็อต — ใช้อัปโหลดคู่กับคลิปบน TikTok/YouTube
export function buildSrt(shots) {
  const ts = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60), ms = Math.round((s % 1) * 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`; };
  let t = 0; let n = 0; const lines = [];
  for (const shot of shots) {
    const d = Number(shot.video?.seconds) || Number(shot.sec) || 8; // ความยาวจริงที่เจน (โมเดล fixedSeconds = 8)
    const text = String(shot.dialogue || "").trim();
    if (text) { n += 1; lines.push(`${n}\n${ts(t + 0.2)} --> ${ts(t + d - 0.2)}\n${text}\n`); }
    t += d;
  }
  return lines.join("\n");
}
