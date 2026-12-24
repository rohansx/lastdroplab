"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, message } from "../../lib/api";
import { useAuth } from "../../lib/auth";

/** Landing page for the "Stop these emails" link in a digest. Works signed out: the link is the proof. */
export default function Unsubscribe() {
  const token = useSearchParams().get("token");
  const { user, setUser } = useAuth();
  const [state, setState] = useState<{ done: boolean; error: string }>({ done: false, error: "" });
  const sent = useRef(false);   // the link works once

  useEffect(() => {
    if (!token || sent.current) return;
    sent.current = true;
    api("/auth/unsubscribe", "POST", { token })
      .then(() => setState({ done: true, error: "" }))
      .catch((e) => setState({ done: false, error: message(e) }));
  }, [token]);
  useEffect(() => {
    if (state.done && user?.email_updates) setUser({ ...user, email_updates: false });
  }, [state.done, user, setUser]);

  const failed = Boolean(state.error) || !token;
  return (
    <div className="page">
      <div className="panel narrow">
        <small>Your account</small>
        <h2 style={{ margin: "12px 0 18px" }}>{state.done ? "Emails stopped" : failed ? "That link did not work" : "One moment…"}</h2>
        {state.done && <p role="status">You will not get update emails any more. Your updates still wait for you in My notebook.</p>}
        {failed && <p role="alert">{state.error || "The link is incomplete."} You can turn the emails off in My notebook instead.</p>}
        <Link href="/me" className="btn">My notebook</Link>
      </div>
    </div>
  );
}
