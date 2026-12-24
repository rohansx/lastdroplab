"use client";
import { useState } from "react";
import { api, fmt, message, type ChallengeDetail, type Run } from "../../lib/api";
import { useGate } from "../../lib/auth";
import ChaiCup from "./ChaiCup";
import ChairFloors from "./ChairFloors";
import { wobble } from "./chair";
import { cooling } from "./cooling";
import ServerRun from "./ServerRun";
import { download, scad, shapeFor, stl } from "./cad";

type Inputs = Record<string, number>;

// ponytail: a copy of each server formula, for the live preview only. The saved score is always the server's.
const PREVIEW: Record<string, (p: Inputs) => number[]> = {
  "cup-tilt/1": (p) => [0.35, 0.5, 0.65].map((mu) => (Math.atan(Math.min(mu, p.radius_mm / 75)) * 180) / Math.PI),
  "wobbly-chair/1": wobble,
  "chai-cooling/1": cooling,
};
const unitOf = (unit: string) => (unit === "°" ? unit : ` ${unit}`);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Try every setting of each input in turn, keep the best (or the smallest of several equally good ones), and go round again
 * until nothing changes, because one input can change what is best for another.
 * ponytail: this can stop at a local best. It finds the true one for every model here; a test checks the chai against all 2,288.
 */
function optimise(model: ChallengeDetail["model"] & object, predict: (p: Inputs) => number[], higher: boolean, from: Inputs) {
  const costs = new Map<string, number>();
  const cost = (p: Inputs) => {
    const key = JSON.stringify(p);
    if (!costs.has(key)) costs.set(key, mean(predict(p)) * (higher ? -1 : 1));
    return costs.get(key)!;
  };
  let best = from;
  for (let round = 0; round < 10; round++) {
    const before = JSON.stringify(best);
    for (const [key, s] of Object.entries(model.inputs)) {
      const options = Array.from({ length: Math.round((s.max - s.min) / s.step) + 1 }, (_, i) => ({ ...best, [key]: s.min + i * s.step }));
      best = options.reduce((a, b) => (cost(b) < cost(a) - 1e-9 ? b : a));
    }
    if (JSON.stringify(best) === before) break;
  }
  return { best, tried: costs.size };
}

/** Sliders for a challenge's reviewed model. Saving posts the inputs; the server computes and stores the result. */
export default function Model({ item, onSaved }: { item: ChallengeDetail; onSaved: (run: string) => void }) {
  const model = item.model!;
  const unit = item.protocol?.unit ?? "";
  const gate = useGate();
  const [params, setParams] = useState<Inputs>(() =>
    Object.fromEntries(Object.entries(model.inputs).map(([k, s]) => {
      const base = model.baseline[k], nudged = base + 12 * s.step;   // start somewhere visibly different from the baseline
      return [k, nudged <= s.max ? nudged : base + Math.floor((s.max - base) / 2 / s.step) * s.step];
    })));
  const [status, setStatus] = useState({ error: "", busy: false });
  const preview = PREVIEW[model.template];
  const [tried, setTried] = useState(0);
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
          {spec.label}: <b>{params[key]}{unitOf(spec.unit)}</b>
          <span className="muted"> · baseline {model.baseline[key]}{unitOf(spec.unit)}</span>
          <input type="range" min={spec.min} max={spec.max} step={spec.step} value={params[key]}
            onChange={(e) => { setTried(0); setParams({ ...params, [key]: Number(e.target.value) }); }} />
        </label>
      ))}
      {model.template === "chai-cooling/1" && <ChaiCup params={params} baseline={model.baseline} />}
      {model.template === "wobbly-chair/1" && <ChairFloors params={params} />}
      {preview && (
        <p className="big" aria-live="polite">
          {fmt(mean(preview(model.baseline)))}{unitOf(unit)} → {fmt(mean(preview(params)))}{unitOf(unit)}
          <small className="muted"> preview, average of {preview(params).length} cases</small>
        </p>
      )}
      {preview && (
        <div className="row">
          <button type="button" onClick={() => {
            const found = optimise(model, preview, item.protocol?.direction === "higher", params);
            setParams(found.best);
            setTried(found.tried);
          }}>Find the best settings</button>
          <span className="muted" role="status">{tried > 0 && `Tried ${tried} settings. This is the model’s best, not proof about real life.`}</span>
        </div>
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
