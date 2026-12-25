import type { Track } from "./physics";
import type { Ask, Job, Pour, Reply } from "./worker";

/** One worker for the page. Each request gets its own answer, whatever order they finish in. */
let worker: Worker | null = null, asked = 0;
const waiting = new Map<number, (r: Reply) => void>();
function send(ask: Ask): Promise<Reply> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url));
    worker.onmessage = ({ data }: MessageEvent<Reply>) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
    worker.onerror = () => { waiting.forEach((done, id) => done({ id, error: "stopped" })); waiting.clear(); worker = null; };
  }
  const id = ++asked;
  return new Promise((done, fail) => {
    waiting.set(id, (r) => (r.error ? fail(new Error(r.error)) : done(r)));
    worker!.postMessage({ ...ask, id });
  });
}

/** Solid things, in Rapier. */
export const run = async (job: Job): Promise<Track> => (await send(job)).track!;
/** Water: a drop into a bowl of this width in mm, or a stream at this angle in degrees. */
export const pour = async (water: "drop" | "stream", amount: number): Promise<Pour> => (await send({ water, amount })).pour!;
