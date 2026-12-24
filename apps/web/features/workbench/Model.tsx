"use client";
import { useState } from "react";
import { api, fmt, message, type ChallengeDetail, type Run } from "../../lib/api";
import { useGate } from "../../lib/auth";

type Inputs = Record<string, number>;

// ponytail: a copy of each server formula, for the live preview only. The saved score is always the server's.
const PREVIEW: Record<string, (p: Inputs) => number[]> = {
  "cup-tilt/1": (p) => [0.35, 0.5, 0.65].map((mu) => (Math.atan(Math.min(mu, p.radius_mm / 75)) * 180) / Math.PI),
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Sliders for a challenge's reviewed model. Saving posts the inputs; the server computes and stores the result. */
export default function Model({ item, onSaved }: { item: ChallengeDetail; onSaved: (run: Run) => void }) {
  const model = item.model!;
  const unit = item.protocol?.unit ?? "";
  const gate = useGate();
  const [params, setParams] = useState<Inputs>(() =>
    Object.fromEntries(Object.entries(model.inputs).map(([k, s]) => [k, Math.min(s.max, model.baseline[k] + 12 * s.step)])));
  const [status, setStatus] = useState({ error: "", busy: false });
  const preview = PREVIEW[model.template];

  async function save() {
    setStatus({ error: "", busy: true });
    try {
      onSaved(await api<Run>(`/challenges/${item.id}/model-runs`, "POST", { params }));
    } catch (e) {
      setStatus({ error: message(e), busy: false });
    }
  }
  return (
    <section className="callout model" aria-label="Model">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>{model.title}</b>
        <span className="tag">Model · not measured</span>
      </div>
      {Object.entries(model.inputs).map(([key, spec]) => (
        <label key={key}>
          {spec.label}: <b>{params[key]} {spec.unit}</b>
          <span className="muted"> · baseline {model.baseline[key]} {spec.unit}</span>
          <input type="range" min={spec.min} max={spec.max} step={spec.step} value={params[key]}
            onChange={(e) => setParams({ ...params, [key]: Number(e.target.value) })} />
        </label>
      ))}
      {preview && (
        <p className="big" aria-live="polite">
          {fmt(mean(preview(model.baseline)))}{unit} → {fmt(mean(preview(params)))}{unit}
          <small className="muted"> preview</small>
        </p>
      )}
      <p className="muted">{model.note}</p>
      <p role="alert">{status.error}</p>
      <button type="button" className="orange" disabled={status.busy} onClick={() => gate(save)}>
        {status.busy ? "Running…" : "Run and save →"}
      </button>
    </section>
  );
}
