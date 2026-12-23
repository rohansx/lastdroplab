"use client";
import { useEffect, useState } from "react";
import { api, message } from "../lib/api";
import { useGate } from "../lib/auth";

type Kind = "vote" | "follow" | "save";
const flag = { vote: "voted", follow: "following", save: "saved" } as const;

interface SignalProps {
  id: string;
  kind: Kind;
  on: boolean;
  count?: number;
  label: (on: boolean, count: number) => string;
  title: string;
  onChange?: () => void;   // called after the server confirms, for callers that show dependent state
}

/**
 * Upvote, follow and save are three separate requests with three separate meanings.
 * Optimistic: flips at once, locks while pending and restores the previous state if the request fails.
 */
export function Signal({ id, kind, on, count = 0, label, title, onChange }: SignalProps) {
  const [state, setState] = useState({ on, count });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const gate = useGate();
  useEffect(() => setState({ on, count }), [on, count]);

  async function toggle() {
    const before = state;
    const next = !before.on;
    setState({ on: next, count: before.count + (next ? 1 : -1) });
    setBusy(true);
    setError("");
    try {
      const result = await api<{ count: number }>(`/challenges/${id}/${kind}`, next ? "PUT" : "DELETE");
      setState({ on: next, count: result.count });
      onChange?.();
    } catch (e) {
      setState(before);
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" aria-pressed={state.on} disabled={busy} title={title} data-signal={kind}
        onClick={() => gate(toggle, kind === "vote" ? `vote=${id}` : "")}>
        {label(state.on, state.count)}
      </button>
      {error && <span role="alert" className="muted">{error}</span>}
    </>
  );
}

export function VoteButton({ id, voted, votes }: { id: string; voted: boolean; votes: number }) {
  return (
    <Signal id={id} kind="vote" on={voted} count={votes} title="Upvote: ask the lab to work on this problem"
      label={(_, n) => `↑ ${n}`} />
  );
}

export { flag };
