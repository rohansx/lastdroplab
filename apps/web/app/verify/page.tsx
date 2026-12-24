"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, message, type User } from "../../lib/api";
import { useAuth } from "../../lib/auth";

/** Landing page for the link in the confirmation email. */
export default function Verify() {
  const token = useSearchParams().get("token");
  const { user, ready, setUser } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<{ done: boolean; error: string }>({ done: false, error: "" });
  const sent = useRef(false);   // the link works once, so never send it twice

  useEffect(() => {
    if (!token || !ready || sent.current) return;
    // The link only confirms the account it was sent for, so a signed-out visitor signs in first and comes back.
    if (!user) return router.replace(`/login?next=${encodeURIComponent(`/verify?token=${token}`)}`);
    sent.current = true;
    api<User>("/auth/verify", "POST", { token })
      .then(() => setState({ done: true, error: "" }))
      .catch((e) => setState({ done: false, error: message(e) }));
  }, [token, ready, user, router]);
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
          <p role="alert">{state.error || "The link is incomplete."} You can send yourself a new one from My notebook.</p>
        )}
        <div className="row">
          <Link href="/#board" className="btn orange">Pick a challenge →</Link>
          <Link href="/me" className="btn">My notebook</Link>
        </div>
      </div>
    </div>
  );
}
