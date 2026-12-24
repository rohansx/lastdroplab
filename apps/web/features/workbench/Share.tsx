"use client";
import { useState, type FormEvent } from "react";
import { api, message } from "../../lib/api";
import { useAuth, useGate } from "../../lib/auth";

/** Share a challenge or a result. Uses the device share sheet where there is one, otherwise copies the link. */
export function Share({ path, text, label = "Share" }: { path: string; text: string; label?: string }) {
  const [done, setDone] = useState("");
  const { user } = useAuth();
  // A signed-in maker's links carry their handle, so they hear when someone joins through one.
  const url = () => window.location.origin + path + (user ? `${path.includes("?") ? "&" : "?"}from=${user.handle}` : "");
  async function share() {
    try {
      if (navigator.share) await navigator.share({ text, url: url() });
      else {
        await navigator.clipboard.writeText(`${text} ${url()}`);
        setDone("Link copied");
        setTimeout(() => setDone(""), 2200);
      }
    } catch {
      // Closing the share sheet is not an error worth reporting.
    }
  }
  const open = (base: string) => window.open(base + encodeURIComponent(`${text} ${url()}`), "_blank", "noopener");
  return (
    <span className="row" style={{ gap: 6 }}>
      <button type="button" onClick={share} title={user ? "Your link includes your handle, so you hear when someone joins through it." : undefined}>↗ {done || label}</button>
      <button type="button" className="mini" aria-label="Share on X" onClick={() => open("https://x.com/intent/post?text=")}>X</button>
      <button type="button" className="mini" aria-label="Share on WhatsApp" onClick={() => open("https://wa.me/?text=")}>WhatsApp</button>
    </span>
  );
}

/** Report a comment, run or challenge to the review desk. */
export function ReportButton({ kind, target }: { kind: "comment" | "run" | "challenge"; target: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const gate = useGate();
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await api("/reports", "POST", { kind, target, reason: new FormData(e.currentTarget).get("reason") });
      setStatus("Thanks. A reviewer will take a look.");
      setOpen(false);
    } catch (e) {
      setStatus(message(e));
    }
  }
  if (status && !open) return <span className="muted" role="status">{status}</span>;
  if (!open) return <button type="button" className="mini plain" onClick={() => gate(() => setOpen(true))}>Report</button>;
  return (
    <form onSubmit={send} style={{ width: "100%" }}>
      <label>
        What is wrong with this {kind}?
        <input name="reason" required minLength={3} maxLength={500} autoFocus />
      </label>
      <div className="row">
        <button className="mini">Send report</button>
        <button type="button" className="mini plain" onClick={() => setOpen(false)}>Cancel</button>
        <span role="alert">{status}</span>
      </div>
    </form>
  );
}
