import type { ChallengeDetail } from "./api";

export const API_URL = process.env.API_URL ?? "http://127.0.0.1:8010";

/** Server-side read used for page metadata and share cards. Anonymous, so drafts and private work never leak. */
export async function fetchChallenge(id: string): Promise<ChallengeDetail | null> {
  try {
    const response = await fetch(`${API_URL}/api/v1/challenges/${encodeURIComponent(id)}`, { cache: "no-store" });
    return response.ok ? ((await response.json()) as ChallengeDetail) : null;
  } catch {
    return null;   // metadata is optional; the page itself reports API failures to the visitor
  }
}
