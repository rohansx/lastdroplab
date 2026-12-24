"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, message, type User } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { safePath } from "../../lib/path";

/** First visit through Google, GitHub or the email sign-in: pick the one public name. */
export default function Welcome() {
  const router = useRouter();
  const query = useSearchParams();
  const { user, ready, setUser } = useAuth();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const named = user && !user.handle.startsWith("new-");
  useEffect(() => {
    if (ready && !user) router.replace("/login");
    if (!named) return;
    try { localStorage.removeItem("ldl.from"); } catch { /* storage blocked */ }   // one sign-up per link
    router.replace(safePath(query.get("next")));
  }, [ready, user, named, query, router]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setUser(await api<User>("/auth/me", "PATCH", { handle: new FormData(e.currentTarget).get("handle") }));
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  if (!user || named) return <p className="page muted">One moment…</p>;
  return (
    <div className="page">
      <div className="panel narrow">
        <small>Welcome to the lab</small>
        <h2 style={{ margin: "12px 0 18px" }}>Pick your handle</h2>
        <form method="post" onSubmit={save}>
          <label>
            Handle
            <input name="handle" required minLength={3} maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,23}"
              autoComplete="off" autoFocus placeholder="spoon_whisperer" />
          </label>
          <p className="muted">Your tests and comments appear under this name. You choose it once.</p>
          <p role="alert">{error}</p>
          <button className="orange" disabled={busy}>Start →</button>
        </form>
      </div>
    </div>
  );
}
