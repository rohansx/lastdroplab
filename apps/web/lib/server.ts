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

export type MakerCard = { handle: string; bio: string; results: number; repeats: number };
export const fetchMaker = (handle: string) => read<MakerCard>(`/users/${encodeURIComponent(handle)}`);
