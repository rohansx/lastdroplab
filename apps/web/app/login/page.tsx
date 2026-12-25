"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, message, type User } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { safePath } from "../../lib/path";

const PROBLEMS: Record<string, string> = {
  failed: "That sign-in did not finish. Please try again.",
  unverified: "Confirm your email address with the sign-in service first, then try again.",
  taken: "That email already belongs to a different sign-in here. Use the one you started with.",
  closed: "This account is not active.",
};

export default function Login() {
  const router = useRouter();
  const query = useSearchParams();
  const { user, ready, setUser } = useAuth();
  const [joining, setJoining] = useState(query.get("mode") === "join");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Only ever return to a path on this site.
  // Worked out after mount: the server cannot know the origin, and both renders must match.
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => setTarget(safePath(query.get("next"))), [query]);
  const next = target ?? "/";

  useEffect(() => {
    if (user && target !== null) router.replace(target);
  }, [user, target, router]);

  const [oidc, setOidc] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ oidc: boolean }>("/auth/methods").then((m) => setOidc(m.oidc)).catch(() => setOidc(false));
  }, []);

  // With an identity provider, its page is the sign-in page. This one only forwards, or says what went wrong.
  const problem = PROBLEMS[query.get("problem") ?? ""] ?? "";
  const forward = useCallback(() => {
    let invited = "";
    try { invited = localStorage.getItem("ldl.from") ?? ""; } catch { /* storage blocked: only the thank-you is lost */ }
    const join = query.get("mode") === "join";
    window.location.replace("/api/v1/auth/oidc/start?" + new URLSearchParams({
      next: safePath(query.get("next")), ...(invited && { invited }), ...(join && { join: "true" }) }));
  }, [query]);
  useEffect(() => {
    if (oidc && ready && !user && !problem) forward();
  }, [oidc, ready, user, problem, forward]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data: Record<string, FormDataEntryValue> = Object.fromEntries(new FormData(e.currentTarget));
      const storage = (use: (s: Storage) => string | null | void) => { try { return use(localStorage) ?? ""; } catch { return ""; } };
      if (joining) data.invited_by = storage((s) => s.getItem("ldl.from"));
      setUser(await api<User>(joining ? "/auth/signup" : "/auth/login", "POST", data));
      if (joining) storage((s) => s.removeItem("ldl.from"));   // one sign-up per link; later accounts are not credited
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (oidc === null || (oidc && !problem)) return <p className="page muted">One moment…</p>;
  if (oidc) {
    return (
      <div className="page">
        <div className="panel narrow">
          <h2 style={{ margin: "12px 0 18px" }}>You are not signed in</h2>
          <p role="alert">{problem}</p>
          <button className="orange" onClick={forward}>Try again →</button>
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <div className="panel narrow">
        <small>{joining ? "Join the lab" : "Welcome back"}</small>
        <h2 style={{ margin: "12px 0 18px" }}>{joining ? "Create your account" : "Sign in"}</h2>
        {next !== "/" && <p>Sign in to finish what you started. We will take you straight back.</p>}
        {/* method="post": if the form is submitted before scripts load, the fields must never end up in the URL */}
        <form method="post" onSubmit={submit}>
          {joining && (
            <label>
              Handle
              <input name="handle" required minLength={3} maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,23}"
                autoComplete="username" placeholder="spoon_whisperer" />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password
            <input name="password" type="password" required minLength={8}
              autoComplete={joining ? "new-password" : "current-password"} />
          </label>
          {joining
            ? <p className="muted">At least 8 characters. Your handle is public; your email never is.</p>
            : <p className="muted"><Link href="/reset">Forgot your password?</Link></p>}
          <p role="alert">{error}</p>
          <div className="row">
            <button className="orange" disabled={busy}>{joining ? "Create account →" : "Sign in →"}</button>
            <button type="button" className="plain" onClick={() => { setJoining(!joining); setError(""); }}>
              {joining ? "I already have an account" : "New here? Create an account"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
