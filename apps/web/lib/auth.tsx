"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type User } from "./api";

type Auth = { user: User | null; ready: boolean; setUser: (u: User | null) => void };
const Context = createContext<Auth>({ user: null, ready: false, setUser: () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Remember whose shared link brought this visitor, for the thank-you if they sign up.
    try {
      const from = new URLSearchParams(window.location.search).get("from");
      if (from && /^[\w-]{3,24}$/.test(from)) localStorage.setItem("ldl.from", from);
    } catch {
      // Storage can be blocked. The visit still works; only the thank-you is lost.
    }
    api<User | null>("/auth/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);
  return <Context.Provider value={{ user, ready, setUser }}>{children}</Context.Provider>;
}

export const useAuth = () => useContext(Context);

const INTENT = "ldl.intent";

/**
 * Returns a guard for member-only actions. Signed in: runs the action. Otherwise sends the visitor to sign in
 * and brings them back to this page, optionally with an intent (such as "vote=7") to finish what they started.
 */
export function useGate() {
  const { user } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const query = useSearchParams();
  return useCallback(
    (action: () => void, intent = "") => {
      if (user) return action();
      const params = new URLSearchParams(query.toString());
      const [key, value] = intent.split("=");
      if (key) params.set(key, value ?? "1");
      if (intent) sessionStorage.setItem(INTENT, intent);   // proof that the visitor clicked, not just a link
      const here = path + (params.size ? "?" + params : "");
      router.push("/login?next=" + encodeURIComponent(here));
    },
    [user, router, path, query],
  );
}

/** Finishes an upvote that was started before signing in. PUT is idempotent, so a reload cannot double-vote. */
export function VoteIntent() {
  const { user } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const query = useSearchParams();
  const target = query.get("vote");
  useEffect(() => {
    if (!user || !target) return;
    // Only finish a vote this visitor started in this tab. A bare ?vote= link from someone else does nothing.
    const started = sessionStorage.getItem(INTENT) === `vote=${target}`;
    sessionStorage.removeItem(INTENT);
    const rest = new URLSearchParams(query.toString());
    rest.delete("vote");
    (started ? api("/challenges/" + encodeURIComponent(target) + "/vote", "PUT") : Promise.resolve())
      .catch(() => {})   // already voted, own brief or gone: nothing to finish
      .finally(() => {
        router.replace(path + (rest.size ? "?" + rest : ""), { scroll: false });
        window.dispatchEvent(new Event("ldl:refresh"));
      });
  }, [user, target, path, query, router]);
  return null;
}

/** Re-run a loader when something elsewhere on the page changed shared data. */
export function useRefresh(reload: () => void) {
  useEffect(() => {
    window.addEventListener("ldl:refresh", reload);
    return () => window.removeEventListener("ldl:refresh", reload);
  }, [reload]);
}
