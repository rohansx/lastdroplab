"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, message } from "../../lib/api";

/** Without a token: ask for a reset email. With the token from that email: choose a new password. */
export default function Reset() {
  const token = useSearchParams().get("token");
  const [state, setState] = useState({ done: false, error: "", busy: false });

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setState({ done: false, error: "", busy: true });
    try {
      await api(token ? "/auth/reset" : "/auth/reset/request", "POST", token ? { token, password: data.password } : data);
      setState({ done: true, error: "", busy: false });
    } catch (e) {
      setState({ done: false, error: message(e), busy: false });
    }
  }
  return (
    <div className="page">
      <div className="panel narrow">
        <small>Your account</small>
        <h2 style={{ margin: "12px 0 18px" }}>{token ? "Choose a new password" : "Reset your password"}</h2>
        {state.done ? (
          <>
            <p role="status">
              {token
                ? "Your password is changed and every other device has been signed out."
                : "If that address has an account, a reset link is on its way. It lasts one hour."}
            </p>
            <Link href="/login" className="btn orange">Sign in →</Link>
          </>
        ) : (
          <form method="post" onSubmit={submit}>   {/* post: fields never reach the URL if scripts have not loaded */}
            {token ? (
              <label>
                New password
                <input name="password" type="password" required minLength={8} autoComplete="new-password" />
              </label>
            ) : (
              <label>
                Email
                <input name="email" type="email" required autoComplete="email" />
              </label>
            )}
            <p role="alert">{state.error}</p>
            <div className="row">
              <button className="orange" disabled={state.busy}>{token ? "Save password →" : "Email me a link →"}</button>
              <Link href="/login" className="btn plain">Back to sign in</Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
