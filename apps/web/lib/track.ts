import { api } from "./api";

export type Tracked = "brief_opened" | "test_started" | "real_test_opened"
  | "home_opened" | "home_ready_fast" | "home_changed" | "home_changed_fast" | "home_replayed"
  | "share_tapped" | "link_copied" | "dare_opened" | "dare_edited";

/**
 * Product analytics: how far visitors get, from the first slider move to a real test. Sends an event name, the challenge
 * and a random per-browser ID. The server hashes the ID and keeps one row per day, so nothing here identifies a person.
 */
export function track(name: Tracked, challenge: string): void {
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
