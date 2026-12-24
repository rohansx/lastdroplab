"use client";
import { useState, type FormEvent } from "react";
import { api, message, type ChallengeDetail } from "../../lib/api";
import { useAuth } from "../../lib/auth";

/** Archive or reopen a challenge from its own page. Shown to reviewers only; the server checks the role again. */
export function LifecycleTools({ item, reload }: { item: ChallengeDetail; reload: () => void }) {
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [into, setInto] = useState("");
  const { user } = useAuth();
  const canReopen = item.status === "replicated" || item.status === "archived";
  function sponsor(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    api(`/review/challenges/${item.id}/sponsor`, "PUT", Object.fromEntries(new FormData(e.currentTarget)))
      .then(reload).catch((e) => setError(message(e)));
  }
  const send = (action: "archive" | "reopen" | "merge") => () => {
    setError("");
    api(`/review/challenges/${item.id}`, "POST", { action, note, into: into.trim().replace(/^.*\/c\//, "").split(/[/?#]/)[0] }).then(reload).catch((e) => setError(message(e)));
  };
  return (
    <details style={{ marginTop: 18 }}>
      <summary className="label">Reviewer tools</summary>
      <label style={{ marginTop: 10 }}>
        Reason (shown on the challenge)
        <input value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        {canReopen && <button type="button" onClick={send("reopen")}>Reopen for testing</button>}
        {item.status !== "archived" && <button type="button" onClick={send("archive")}>Archive challenge</button>}
        <span role="alert">{error}</span>
      </div>
      {["submitted", "open", "testing", "replicated"].includes(item.status) && (
        <div style={{ marginTop: 14 }}>
          <label>Duplicate of (paste its link)
            <input value={into} maxLength={200} placeholder="/c/68" onChange={(e) => setInto(e.target.value)} />
          </label>
          <p className="muted">Followers move across. Votes and results stay here, and reopening undoes the merge.</p>
          <button type="button" className="mini" disabled={!into.trim()} onClick={send("merge")}>Merge into that challenge</button>
        </div>
      )}
      {user?.role === "admin" && (
        <form onSubmit={sponsor} key={item.sponsor + item.sponsor_url} style={{ marginTop: 14 }}>
          <div className="split">
            <label>Sponsor name (empty removes it)<input name="name" maxLength={60} defaultValue={item.sponsor} /></label>
            <label>Sponsor link<input name="url" type="url" maxLength={200} placeholder="https://" defaultValue={item.sponsor_url} /></label>
          </div>
          <button className="mini">Save sponsor</button>
        </form>
      )}
    </details>
  );
}

/**
 * Publish a new version of the test method. Old results keep their own ranking under the old version,
 * so a pinned comment or an edit can never silently change what was measured.
 */
export function MethodEditor({ item, reload }: { item: ChallengeDetail; reload: () => void }) {
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const p = item.protocol!;
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setError("");
    api<{ version: number }>(`/challenges/${item.id}/protocols`, "POST", {
      ...f, min_pairs: Number(f.min_pairs), tolerance: f.tolerance === "" ? null : Number(f.tolerance),
      evidence_required: f.evidence_required === "on",
    })
      .then((made) => { setDone(`Method v${made.version} is now active. Followers were told.`); reload(); })
      .catch((e) => setError(message(e)));
  }
  return (
    <details style={{ margin: "14px 0" }}>
      <summary className="label">Revise the method (reviewers)</summary>
      <form onSubmit={save} className="callout" key={p.id}>
        <p className="muted">Saving creates method v{p.version + 1}. Results under v{p.version} move to a historical ranking.</p>
        <label>Metric<input name="metric" required maxLength={100} defaultValue={p.metric} /></label>
        <div className="split">
          <label>Unit<input name="unit" maxLength={20} defaultValue={p.unit} /></label>
          <label>
            Better is
            <select name="direction" className="wide" defaultValue={p.direction}>
              <option value="lower">Lower</option>
              <option value="higher">Higher</option>
            </select>
          </label>
          <label>
            Scale
            <select name="scale" className="wide" defaultValue={p.scale}>
              <option value="ratio">Has a true zero (percentages allowed)</option>
              <option value="interval">No true zero, such as dB or °C</option>
            </select>
          </label>
          <label>Paired trials needed<input name="min_pairs" type="number" min={1} max={20} required defaultValue={p.min_pairs} /></label>
        </div>
        <label>Method<textarea name="method" required maxLength={1200} defaultValue={p.method} /></label>
        <label>What must stay fixed<textarea name="constraints" maxLength={600} defaultValue={p.constraints} /></label>
        <label>
          Repeat tolerance in {p.unit || "units"} (empty = within 25% of the original gain)
          <input name="tolerance" type="number" min={0} step="any" defaultValue={p.tolerance ?? ""} />
        </label>
        <label style={{ textTransform: "none", font: "14px Arial", letterSpacing: 0 }}>
          <input type="checkbox" name="evidence_required" defaultChecked={p.evidence_required}
            style={{ display: "inline", width: "auto", margin: "0 8px 0 0" }} />
          Evidence is required to be ranked
        </label>
        <div className="row" style={{ marginTop: 12 }}>
          <button>Publish new version</button>
          <span role="alert">{error}</span>
          <span role="status" className="muted">{done}</span>
        </div>
      </form>
    </details>
  );
}
