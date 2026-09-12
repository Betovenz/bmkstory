// รัน ffmpeg (wasm) ใน worker thread — core.exec เป็น synchronous ถ้ารันบน main thread bridge จะค้างทั้งตัวระหว่างประกอบ (~2 นาที/4 คลิป)
import { parentPort, workerData } from "node:worker_threads";
import { mergeClips } from "./assemble.mjs";

mergeClips({ ...workerData, onLog: (line) => { if (/time=|frame=/.test(line)) parentPort.postMessage({ type: "log", line }); } })
  .then((result) => parentPort.postMessage({ type: "done", result }))
  .catch((error) => parentPort.postMessage({ type: "error", message: error?.message || String(error) }));
