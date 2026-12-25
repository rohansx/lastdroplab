import { simulate, type Inputs, type Track } from "./physics";
import { drop, stream, tanker } from "./water";

export type Job = { template: string; params: Inputs; which: number };
export type Pour = { value: number; frames: Float32Array[]; ball?: number[] };
export type Ask = Job | { water: "drop" | "stream" | "tank"; amount: number; which?: number };
export type Reply = { id: number; track?: Track; pour?: Pour; error?: string };

const DEEP = 0.09, OFF_CENTRE = 0.004;      // the water and the aim of the drop people watch, m

// Physics runs off the page's own thread, so sliders and scrolling stay smooth while it works.
self.onmessage = async ({ data }: MessageEvent<Ask & { id: number }>) => {
  const { id } = data;
  try {
    if ("water" in data) {
      const pour: Pour = data.water === "drop" ? drop(DEEP, data.amount / 1000, OFF_CENTRE, 0.006)
        : data.water === "tank" ? tanker(data.amount, data.which ?? 0) : stream(data.amount);
      self.postMessage({ id, pour } satisfies Reply);
    } else self.postMessage({ id, track: await simulate(data.template, data.params, data.which) } satisfies Reply);
  } catch (e) {
    self.postMessage({ id, error: String(e) } satisfies Reply);
  }
};
