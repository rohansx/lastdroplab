import type { Track } from "./physics";
import type { Ask, Job, Pour, Reply } from "./worker";

/** Each request gets its own answer, whatever order they finish in. Water has two workers, so both pictures are worked out at once. */
let asked = 0;
const workers: (Worker | null)[] = [null, null];
const waiting = new Map<number, { seat: number; done: (r: Reply) => void }>();
function start(seat: number): Worker {
  const worker = new Worker(new URL("./worker.ts", import.meta.url));
  worker.onmessage = ({ data }: MessageEvent<Reply>) => { waiting.get(data.id)?.done(data); waiting.delete(data.id); };
  worker.onerror = () => {
    workers[seat] = null;
    for (const [id, w] of [...waiting]) if (w.seat === seat) { w.done({ id, error: "stopped" }); waiting.delete(id); }
  };
  return worker;
}
function send(ask: Ask): Promise<Reply> {
  const id = ++asked, seat = "water" in ask ? id % 2 : 0;
  const worker = (workers[seat] ??= start(seat));
  return new Promise((done, fail) => {
    waiting.set(id, { seat, done: (r) => (r.error ? fail(new Error(r.error)) : done(r)) });
    worker.postMessage({ ...ask, id });
  });
}

/** Solid things, in Rapier. */
export const run = async (job: Job): Promise<Track> => (await send(job)).track!;
/** Water: a drop into a bowl of this width in mm, a stream at this angle in degrees, or a braking tank with this many dividers. */
export const pour = async (water: "drop" | "stream" | "tank", amount: number, which?: number): Promise<Pour> => (await send({ water, amount, which })).pour!;
