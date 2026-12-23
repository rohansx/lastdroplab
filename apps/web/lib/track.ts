import { api } from "./api";

/**
 * Product analytics: which briefs get opened and which tests get started. Sends an event name, the challenge
 * and a random per-browser ID. The server hashes the ID and keeps one row per day, so nothing here identifies a person.
 */
export function track(name: "brief_opened" | "test_started", challenge: string): void {
  try {
    let visitor = localStorage.getItem("ldl.visitor");
    if (!visitor) {
      visitor = crypto.randomUUID();
      localStorage.setItem("ldl.visitor", visitor);
    }
    api("/events", "POST", { name, challenge, visitor }).catch(() => {});   // analytics must never break the page
  } catch {
    // Storage blocked: skip analytics rather than interrupt the visitor.
  }
}
