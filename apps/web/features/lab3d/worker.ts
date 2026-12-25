import { simulate, type Inputs, type Track } from "./physics";

export type Job = { id: number; template: string; params: Inputs; which: number };
export type Reply = { id: number; track?: Track; error?: string };

// Physics runs off the page's own thread, so sliders and scrolling stay smooth while it works.
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  const { id, template, params, which } = data;
  try {
    self.postMessage({ id, track: await simulate(template, params, which) } satisfies Reply);
  } catch (e) {
    self.postMessage({ id, error: String(e) } satisfies Reply);
  }
};
