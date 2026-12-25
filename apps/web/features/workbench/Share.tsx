"use client";
import { useState, type FormEvent } from "react";
import { api, message } from "../../lib/api";
import { useAuth, useGate } from "../../lib/auth";
import { track } from "../../lib/track";

/** Share a challenge or a result. Uses the device share sheet where there is one, otherwise copies the link. */
export function Share({ path, text, label = "Share" }: { path: string; text: string; label?: string }) {
  const [done, setDone] = useState("");
  const [manual, setManual] = useState("");      // shown when this browser will not let the page copy
  const { user } = useAuth();
  // A signed-in maker's links carry their handle, so they hear when someone joins through one.
  const url = () => window.location.origin + path + (user ? `${path.includes("?") ? "&" : "?"}from=${user.handle}` : "");
  const challenge = path.split("/")[2];           // every shared path is /c/{id}/…
  async function share() {
    track("share_tapped", challenge);
    if (navigator.share) {
      try {
        return await navigator.share({ text, url: url() });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;   // they closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url()}`);
      track("link_copied", challenge);
      setManual("");
      setDone("Link copied");
      setTimeout(() => setDone(""), 2200);
    } catch {
      setManual(`${text} ${url()}`);
    }
  }
  const open = (base: string) => {
    track("share_tapped", challenge);
    window.open(base + encodeURIComponent(`${text} ${url()}`), "_blank", "noopener");
  };
  return (
    <span className="row" style={{ gap: 6 }}>
      <button type="button" onClick={share} title={user ? "Your link includes your handle, so you hear when someone joins through it." : undefined}>↗ {done || label}</button>
      <button type="button" className="mini" aria-label="Share on X" onClick={() => open("https://x.com/intent/post?text=")}>X</button>
      <button type="button" className="mini" aria-label="Share on WhatsApp" onClick={() => open("https://wa.me/?text=")}>WhatsApp</button>
      {manual && (
        <label style={{ flexBasis: "100%" }}>
          Copy this link
          <input readOnly autoFocus value={manual} onFocus={(e) => e.target.select()} />
        </label>
      )}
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
