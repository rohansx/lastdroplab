"use client";
import { useState } from "react";
import { api, fmt, message, type ChallengeDetail, type Run } from "../../lib/api";
import { useGate } from "../../lib/auth";
import ServerRun from "./ServerRun";
import { download, scad, shapeFor, stl } from "./cad";

type Inputs = Record<string, number>;

// ponytail: a copy of each server formula, for the live preview only. The saved score is always the server's.
const PREVIEW: Record<string, (p: Inputs) => number[]> = {
  "cup-tilt/1": (p) => [0.35, 0.5, 0.65].map((mu) => (Math.atan(Math.min(mu, p.radius_mm / 75)) * 180) / Math.PI),
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Sliders for a challenge's reviewed model. Saving posts the inputs; the server computes and stores the result. */
export default function Model({ item, onSaved }: { item: ChallengeDetail; onSaved: (run: string) => void }) {
  const model = item.model!;
  const unit = item.protocol?.unit ?? "";
  const gate = useGate();
  const [params, setParams] = useState<Inputs>(() =>
    Object.fromEntries(Object.entries(model.inputs).map(([k, s]) => [k, Math.min(s.max, model.baseline[k] + 12 * s.step)])));
  const [status, setStatus] = useState({ error: "", busy: false });
  const preview = PREVIEW[model.template];
  const shape = shapeFor(model.template, params);
  const file = `test-block-r${params.radius_mm}mm`;

  async function save() {
    setStatus({ error: "", busy: true });
    try {
      onSaved((await api<Run>(`/challenges/${item.id}/model-runs`, "POST", { params })).id);
    } catch (e) {
      setStatus({ error: message(e), busy: false });
    }
  }
  return (
    <section className="callout model" aria-label="Model">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>{model.title}</b>
        <span className="tag">{model.engines ? "Simulation" : "Model"} · not measured</span>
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
      {model.modes.length > 0 ? <ServerRun item={item} params={params} onSaved={onSaved} /> : (
        <>
          <p role="alert">{status.error}</p>
          <button type="button" className="orange" disabled={status.busy} onClick={() => gate(save)}>
            {status.busy ? "Running…" : "Run and save →"}
          </button>
        </>
      )}
      {shape && (
        <div style={{ marginTop: 14 }}>
          <b>Test it for real</b>
          <p className="muted">
            A solid cylinder, {shape.radius * 2} mm wide and {shape.height} mm tall, has its centre of mass at the height this model assumes.
            Print it with 100% infill, tilt it slowly and record the angle where it first moves.
          </p>
          <div className="row">
            <button type="button" className="mini" onClick={() => download(`${file}.stl`, stl(shape), "model/stl")}>Download to print (STL)</button>
            <button type="button" className="mini" onClick={() => download(`${file}.scad`, scad(shape), "text/plain")}>Download to edit (OpenSCAD)</button>
          </div>
        </div>
      )}
    </section>
  );
}
