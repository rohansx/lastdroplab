"use client";
import { useState, type FormEvent } from "react";
import { api, message, type Design } from "../../lib/api";
import { useGate } from "../../lib/auth";

export const approachLabel = { human: "Human idea", ai: "AI-assisted", nature: "Nature-inspired" };
const licences = {
  "": "Not decided yet", "CC BY 4.0": "Anyone may use it if they credit me (CC BY 4.0)",
  "CC BY-SA 4.0": "Same, and changes stay open too (CC BY-SA 4.0)", "CC0 1.0": "No conditions (CC0 1.0)",
  "All rights reserved": "All rights reserved",
};

/** Choose which design a run tests, or describe a new one. Params capture the settings that were tested. */
export default function DesignPicker({ challenge, designs, value, locked, params, onChange, onCreated }: {
  challenge: string;
  designs: Design[];
  value: string;            // revision id, or "" for a quick comparison without a design
  locked: boolean;          // repeats must test the original revision
  params: Record<string, number | string>;
  onChange: (revision: string) => void;
  onCreated: (revision: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const gate = useGate();
  const chosen = designs.find((d) => d.revisions.some((r) => r.id === value));

  async function send(path: string, body: Record<string, unknown>, key: "revision_id" | "id") {
    setBusy(true);
    setError("");
    try {
      const made = await api<Record<string, string>>(path, "POST", { ...body, params });
      setAdding(false);
      onCreated(made[key]);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    send(`/challenges/${challenge}/designs`, Object.fromEntries(new FormData(e.currentTarget)), "revision_id");
  }
  return (
    <>
      <label>
        Design under test
        <select className="wide" value={value} disabled={locked} onChange={(e) => onChange(e.target.value)}>
          <option value="">Quick comparison, no saved design</option>
          {designs.map((d) => (
            <optgroup key={d.id} label={`${d.title} · @${d.owner_handle}`}>
              {d.revisions.map((r) => <option key={r.id} value={r.id}>{d.title} · revision {r.number}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {chosen && (
        <p className="muted">
          <span className="tag">{approachLabel[chosen.approach]}</span> {chosen.description}
          {chosen.credits && <> Credit: {chosen.credits}.</>}
          {" "}Licence: {chosen.licence || "not stated, so ask before reusing"}.
          {" "}
          {/* Everything a stranger needs to rebuild this exact revision, as one file to save or send. */}
          <a download={`${chosen.title.replace(/[^\w-]+/g, "-")}-build-sheet.json`}
            href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({
              challenge, design: chosen.title, by: chosen.owner_handle, approach: chosen.approach,
              description: chosen.description, credits: chosen.credits, licence: chosen.licence || "Not stated",
              revision: chosen.revisions.find((r) => r.id === value),
            }, null, 2))}`}>Download build sheet ↓</a>
        </p>
      )}
      {!locked && !adding && (
        <div className="row" style={{ marginBottom: 14 }}>
          <button type="button" className="mini" onClick={() => gate(() => setAdding(true))}>＋ Describe a new design</button>
          {chosen?.mine && (
            <button type="button" className="mini" disabled={busy}
              onClick={() => send(`/designs/${chosen.id}/revisions`, { notes: "Updated settings" }, "id")}>
              ＋ Save current settings as a new revision
            </button>
          )}
        </div>
      )}
      {adding && (
        <form onSubmit={create} className="callout">
          <label>Name<input name="title" required minLength={3} maxLength={80} placeholder="Tilted 18° with a lip" autoFocus /></label>
          <label>What did you change?<textarea name="description" maxLength={1200} placeholder="Sketch, material, dimensions, anything a stranger needs to rebuild it." /></label>
          <label>
            Approach
            <select name="approach" className="wide">
              {Object.entries(approachLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Credit a source design or idea (optional)<input name="credits" maxLength={200} /></label>
          <label>
            How may others use this design?
            <select name="licence" className="wide" defaultValue={chosen?.licence === "CC BY-SA 4.0" ? chosen.licence : ""}>
              {Object.entries(licences).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {chosen && <input type="hidden" name="parent_id" value={chosen.id} />}
          <div className="row">
            <button disabled={busy}>Save design</button>
            <button type="button" className="plain" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
      <p role="alert">{error}</p>
    </>
  );
}
