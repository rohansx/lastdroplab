"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, message, type User } from "../../lib/api";
import { useAuth } from "../../lib/auth";

/** Landing page for the link in the confirmation email. */
export default function Verify() {
  const token = useSearchParams().get("token");
  const { user, setUser } = useAuth();
  const [state, setState] = useState<{ done: boolean; error: string }>({ done: false, error: "" });
  const sent = useRef(false);   // the link works once, so never send it twice

  useEffect(() => {
    if (!token || sent.current) return;
    sent.current = true;
    api<User>("/auth/verify", "POST", { token })
      .then(() => setState({ done: true, error: "" }))
      .catch((e) => setState({ done: false, error: message(e) }));
  }, [token]);
  // Refresh the signed-in account so the rest of the site sees the confirmed address.
  useEffect(() => {
    if (state.done && user && !user.verified) setUser({ ...user, verified: true });
  }, [state.done, user, setUser]);

  return (
    <div className="page">
      <div className="panel narrow">
        <small>Your account</small>
        <h2 style={{ margin: "12px 0 18px" }}>{state.done ? "Email confirmed" : state.error || !token ? "That link did not work" : "Confirming…"}</h2>
        {state.done && <p role="status">Thanks. You can now post results, briefs and comments.</p>}
        {(state.error || !token) && (
          <p role="alert">{state.error || "The link is incomplete."} You can send yourself a new one from My lab.</p>
        )}
        <div className="row">
          <Link href="/#board" className="btn orange">Pick a challenge →</Link>
          <Link href="/me" className="btn">My lab</Link>
        </div>
      </div>
    </div>
  );
}
