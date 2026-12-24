import type { ChallengeDetail } from "./api";

export const API_URL = process.env.API_URL ?? "http://127.0.0.1:8010";

/** Server-side read used for page metadata and share cards. Anonymous, so drafts and private work never leak. */
async function read<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_URL}/api/v1${path}`, { cache: "no-store" });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;   // metadata is optional; the page itself reports API failures to the visitor
  }
}

export const fetchChallenge = (id: string) => read<ChallengeDetail>(`/challenges/${encodeURIComponent(id)}`);

export type Finding = {
  design: string | null; performer: string; improvement: number; percent: number | null; unit: string;
  direction: "lower" | "higher"; repeated_by: string[];
};
/** The confirmed result on a replicated challenge, or null when there is none. */
export const fetchFinding = async (id: string) =>
  (await read<Finding[]>(`/findings?challenge=${encodeURIComponent(id)}`))?.[0] ?? null;

export type MakerCard = { handle: string; bio: string; results: number; repeats: number };
export const fetchMaker = (handle: string) => read<MakerCard>(`/users/${encodeURIComponent(handle)}`);
