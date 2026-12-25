export type User = {
  id: string; handle: string; role: "member" | "reviewer" | "admin"; bio: string;
  verified: boolean; email_updates: boolean; must_verify: boolean;   // must_verify: this site requires a confirmed email to contribute
};
export const groups = ["Kitchen", "Bathroom", "Home", "Outdoors", "Other"];
export type Status = "draft" | "submitted" | "open" | "testing" | "replicated" | "archived";
export type Protocol = {
  id: string; version: number; metric: string; unit: string; direction: "lower" | "higher";
  scale: "ratio" | "interval"; method: string; constraints: string; min_pairs: number;
  tolerance: number | null; evidence_required: boolean; created: string;
  statistic: "mean" | "median"; template: string;
};
export type Challenge = {
  id: string; legacy: number | null; title: string; category: string; metric: string; brief: string;
  method: string; status: Status; review_note: string; help_wanted: boolean; published: string | null;
  created: string; author_handle: string | null; votes: number; comments: number; runs: number;
  playable: boolean; min_pairs: number | null;   // it has a model to play with; pairs needed for a ranked home test
  best_percent: number | null; voted: boolean; saved: boolean; following: boolean;
  sponsor: string; sponsor_url: string;   // a disclosed label only; never affects ranking
  scene: unknown;                          // a Sketch Engine scene or null; validate before drawing
};
export type ChallengeDetail = Challenge & {
  protocol: Protocol | null; muted: boolean; can: { edit: boolean; review: boolean; participate: boolean };
  parent: { id: string; title: string } | null;   // the brief this one was forked from
  merged: { id: string; title: string } | null;   // set when a reviewer closed this one as a duplicate
  plan: Plan | null;
  model: Model | null;                             // set only when the current method has a reviewed model
};
export type Plan = Record<(typeof planFields)[number][0], string>;
/** The plan a creator can fill in. Every field is optional. */
export const planFields = [
  ["constraints", "Keep fixed", "One A4 sheet, no glue, same thrower"],
  ["baseline", "Compare against", "A plain dart fold, photographed before the test"],
  ["adjustable", "What may change", "Wing fold position and launch angle"],
  ["scoring", "How to score it", "Median distance of five pairs. Farther is better"],
  ["verification", "How someone else checks it", "A second person folds their own and alternates five throws of each"],
  ["engine", "What does the testing", "Real throws, a formula or a simulator"],
  ["model", "The theory behind it", "The formula or idea, and where it stops working"],
  ["simulation", "How a simulation would run", "Inputs, solver version and what it leaves out"],
] as const;
export type Starter = { key: string; label: string; metric: string; method: string; plan: Partial<Plan>; scene: string | null };
export type Proposal = Omit<Starter, "label" | "key"> & {
  title: string; category: string; assumptions: string[]; note: string; source: string;
  similar: { id: string; title: string; has_model: boolean }[];
};
export type Model = {
  template: string; title: string; note: string; baseline: Record<string, number>;
  engines: string;       // the physics engines that simulate it, or "" for a formula
  modes: string[];       // server run sizes; empty when it runs at once
  available: boolean;    // false while this site has server runs switched off
  inputs: Record<string, { label: string; unit: string; min: number; max: number; step: number }>;
};
export type Quote = { id: string | null; cached_run: string | null; cap: number; max_seconds: number; runs_left: number };
export type Job = { id: string; state: "queued" | "running" | "uncertain" | "done" | "failed" | "cancelled"; run: string | null; error: string };
export type Page = { items: Challenge[]; total: number; next_cursor: number | null };
export type Evidence = { id: string; mime: string; name: string; state: string };
export type Run = {
  id: string; challenge: string; challenge_title?: string; performer: string; mine: boolean;
  kind: "physical" | "simulation" | "illustration"; state: "pending" | "accepted" | "rejected" | "conflict";
  review_note: string; notes: string; pairs: [number, number][]; baseline: number; variant: number;
  improvement: number; percent: number | null; agrees: boolean | null; repeat_of: string | null;
  revision: string | null; revision_number: number | null; design_title: string | null; design_id: string | null;
  approach: string | null; protocol_version: number; unit: string; direction: "lower" | "higher";
  min_pairs: number; evidence: Evidence[]; ranked: boolean; spread: [number, number]; created: string;
  statistic: "mean" | "median"; wins: number; ties: number; losses: number;
  failed: number; conditions: string;
  params: Record<string, number> | null;   // inputs of a server-computed model run
  has_replay: boolean;
};
export type Replay = {
  template: string; case: string; frame_ms: number;
  params: [Record<string, number>, Record<string, number>];      // baseline, then this design
  frames: [number[][], number[][]];   // a wheel's x mm, y mm and turn in radians, or water heights in mm along one compartment
};
export type Ranking = { protocol_version: number; kind: Run["kind"]; current: boolean; run_ids: string[] };
export type Revision = { id: string; number: number; params: Record<string, string | number>; notes: string };
export type Design = {
  id: string; title: string; description: string; approach: "human" | "ai" | "nature"; credits: string; licence: string;
  parent: string | null; owner_handle: string; mine: boolean; revisions: Revision[];
};
export type Comment = {
  id: string; parent: string | null; run: string | null; created: string; pinned: boolean; edited: boolean;
  state: "visible" | "hidden" | "deleted"; helpful: number; reacted: boolean; body: string; author: string;
  author_role: string; mine: boolean;
};
export type Note = { id: number; text: string; link: string; read: boolean; created: string };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const fallback: Record<number, string> = {
  401: "Sign in to continue.",
  403: "You are not allowed to do that.",
  404: "We could not find that.",
  409: "That changed while you were away. Reload and try again.",
  422: "Check the highlighted fields and try again.",
  429: "Slow down a little and try again in a moment.",
};

/** One typed entry point for every request. Throws ApiError with a message that is safe to show. */
export async function api<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  let response: Response;
  const form = data instanceof FormData;
  try {
    response = await fetch("/api/v1" + path, {
      method,
      headers: data && !form ? { "Content-Type": "application/json" } : undefined,
      body: form ? data : data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new ApiError(0, "You appear to be offline. Your work is still here, so retry when you are back.");
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new ApiError(response.status, detail ?? fallback[response.status] ?? "Something went wrong. Please retry.");
  }
  return body as T;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please retry.");

/** Display rounding only. Stored values are never rounded. */
export const fmt = (n: number) => String(Number(n.toPrecision(3)));
/** Percentages show one decimal at most: 36.4%. */
export const pct = (n: number) => `${Math.round(Math.abs(n) * 10) / 10}%`;
export const num = (c: { legacy: number | null }) => (c.legacy ? String(c.legacy).padStart(3, "0") : "NEW");
export const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** "4 g less" for lower-is-better, "4 cm more" for higher-is-better. */
export function gain(r: Pick<Run, "improvement" | "unit" | "direction" | "percent">) {
  const size = fmt(Math.abs(r.improvement)) + (r.unit ? " " + r.unit : "");
  const better = r.improvement > 0;
  const word = r.improvement === 0 ? "no change" : (r.direction === "lower") === better ? "less" : "more";
  const text = r.improvement === 0 ? word : `${size} ${word}`;
  return { text, better, percent: r.percent === null ? null : pct(r.percent) };
}

/** A model's inputs in words: { corner_mm: 12 } is "corner 12 mm". */
export const inputs = (params: Record<string, number>): string =>
  Object.entries(params).map(([k, v]) => (k.endsWith("_mm") ? `${k.slice(0, -3)} ${v} mm` : k === "warm_c" ? `warmed ${v} °C above the room` : k.endsWith("_c") ? `${k.slice(0, -2)} ${v} °C` : k.endsWith("_deg") ? `${k.slice(0, -4)} ${v}°` : `${k} ${v}`).replace(/_/g, " ")).join(", ");
