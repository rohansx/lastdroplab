"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, fmt, message, type ChallengeDetail, type Run } from "../../lib/api";
import { useGate } from "../../lib/auth";
import { playable } from "../lab3d/physics";
import { PLAIN } from "../lab3d/plain";
import Wish from "../lab3d/Wish";
import BowlStreams from "./BowlStreams";
import { bowl } from "./bowl";
import ChaiCup from "./ChaiCup";
import { wobble } from "./chair";
import { cooling } from "./cooling";
import ServerRun from "./ServerRun";
import { Share } from "./Share";
import { download, partFor, stl } from "./cad";

type Inputs = Record<string, number>;
const Stage = dynamic(() => import("../lab3d/Stage"), { ssr: false, loading: () => <div className="viewer" /> });

// ponytail: a copy of each server formula, for the live preview only. The saved score is always the server's.
const PREVIEW: Partial<Record<string, (p: Inputs) => number[]>> = {
  "cup-tilt/1": (p) => [0.35, 0.5, 0.65].map((mu) => (Math.atan(Math.min(mu, p.radius_mm / 75)) * 180) / Math.PI),
  "wobbly-chair/1": wobble,
  "chai-cooling/1": cooling,
  "splash-bowl/1": bowl,
};
const unitOf = (unit: string) => (unit === "°" ? unit : ` ${unit}`);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Try every combination of settings when there are few enough, and keep the best (the smallest of several equally good ones).
 * Otherwise try every setting of each input in turn, and go round again until nothing changes.
 * ponytail: going in turns can stop at a local best. Only the chair needs it, and there each input affects its own floor alone.
 */
function optimise(model: ChallengeDetail["model"] & object, predict: (p: Inputs) => number[], higher: boolean, from: Inputs) {
  const costs = new Map<string, number>();
  const cost = (p: Inputs) => {
    const key = JSON.stringify(p);
    if (!costs.has(key)) costs.set(key, mean(predict(p)) * (higher ? -1 : 1));
    return costs.get(key)!;
  };
  const better = (a: Inputs, b: Inputs) => (cost(b) < cost(a) - 1e-9 ? b : a);
  const vary = (p: Inputs, key: string) => {
    const s = model.inputs[key];
    return Array.from({ length: Math.round((s.max - s.min) / s.step) + 1 }, (_, i) => ({ ...p, [key]: s.min + i * s.step }));
  };
  const keys = Object.keys(model.inputs);
  let best = from;
  if (keys.reduce((n, key) => n * vary(from, key).length, 1) <= 5000) {
    best = keys.reduce((all, key) => all.flatMap((p) => vary(p, key)), [from]).reduce(better);
  } else {
    for (let round = 0; round < 10; round++) {
      const before = JSON.stringify(best);
      for (const key of keys) best = vary(best, key).reduce(better);
      if (JSON.stringify(best) === before) break;
    }
  }
  return { best, tried: costs.size };
}

/** Settings carried by a dare link, "35,70" in slider order. Anything a slider could not show is ignored. */
function dared(model: ChallengeDetail["model"] & object, given: string | null): Inputs | null {
  const specs = Object.entries(model.inputs), values = (given ?? "").split(",").map((v) => (v.trim() ? Number(v) : NaN));
  const fits = values.length === specs.length && specs.every(([, s], i) =>
    values[i] >= s.min && values[i] <= s.max && Number.isInteger((values[i] - s.min) / s.step));
  return fits ? Object.fromEntries(specs.map(([key], i) => [key, values[i]])) : null;
}

/** Sliders for a challenge's reviewed model. Saving posts the inputs; the server computes and stores the result. */
export default function Model({ item, onSaved }: { item: ChallengeDetail; onSaved: (run: string) => void }) {
  const model = item.model!;
  const unit = item.protocol?.unit ?? "";
  const gate = useGate();
  const plays = playable(model.template);
  // The friend's score is worked out here from their settings, so a link cannot claim a score its design does not get.
  const target = dared(model, useSearchParams().get("try"));
  const [params, setParams] = useState<Inputs>(() => target ? { ...model.baseline } :   // a dare starts from the bottom
    PLAIN[model.template] ? PLAIN[model.template].ideas[0].params :      // open on something worth seeing beside the usual one
    Object.fromEntries(Object.entries(model.inputs).map(([k, s]) => {
      const base = model.baseline[k], nudged = base + 12 * s.step;   // start somewhere visibly different from the baseline
      return [k, nudged <= s.max ? nudged : base + Math.floor((s.max - base) / 2 / s.step) * s.step];
    })));
  const [status, setStatus] = useState({ error: "", busy: false });
  const preview = PREVIEW[model.template];
  const [tried, setTried] = useState(0);
  const part = partFor(model.template, params);
  const panel = useRef<HTMLElement>(null);
  const higher = item.protocol?.direction === "higher";
  const score = (p: Inputs) => (preview ? `${fmt(mean(preview(p)))}${unitOf(unit)}` : "");
  const lead = target && preview ? (mean(preview(params)) - mean(preview(target))) * (higher ? 1 : -1) : 0;
  useEffect(() => {   // the page loads its data first, so the browser cannot jump here by itself
    if (window.location.hash === "#model" || target) panel.current?.scrollIntoView();
  }, []);

  async function save() {
    setStatus({ error: "", busy: true });
    try {
      onSaved((await api<Run>(`/challenges/${item.id}/model-runs`, "POST", { params })).id);
    } catch (e) {
      setStatus({ error: message(e), busy: false });
    }
  }
  const drawing = model.template === "chai-cooling/1" ? <ChaiCup params={params} baseline={model.baseline} />
    : model.template === "splash-bowl/1" ? <BowlStreams params={params} /> : null;
  const total = preview && (
    <p className="big" aria-live="polite">
        {fmt(mean(preview(model.baseline)))}{unitOf(unit)} → {fmt(mean(preview(params)))}{unitOf(unit)}
        <small className="muted"> usual → yours, average of all {preview(params).length}</small>
      </p>
  );
  return (
    <section ref={panel} className="callout model" aria-label="Model" style={{ scrollMarginTop: 24 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>{PLAIN[model.template]?.ask ?? model.title}</h3>
        <span className="tag">{model.engines ? "Simulation" : "Model"} · not measured</span>
      </div>
      {target && preview && (
        <p role="status">
          <b>{score(params) === score(target) ? `You matched your friend’s ${score(target)}.`
            : lead > 0 ? `You beat your friend’s ${score(target)}. Dare them back.`
            : `A friend got ${score(target)}. Can you go ${higher ? "higher" : "lower"}?`}</b>
        </p>
      )}
      <div className={plays || drawing ? "play" : undefined}>
      <div>
      {plays && <Stage template={model.template} params={params} baseline={model.baseline} unit={unit} higher={higher} />}
      {drawing}
      {preview && !plays && total}
      </div>
      <div>
      {PLAIN[model.template] && <Wish challenge={item.id} template={model.template} onPick={(p) => { setTried(0); setParams(p); }} />}
      {Object.entries(model.inputs).map(([key, spec]) => (
        <label key={key}>
          {spec.label}: <b>{params[key]}{unitOf(spec.unit)}</b>
          <span className="muted"> · usual {model.baseline[key]}{unitOf(spec.unit)}</span>
          <input type="range" min={spec.min} max={spec.max} step={spec.step} value={params[key]}
            onChange={(e) => { setTried(0); setParams({ ...params, [key]: Number(e.target.value) }); }} />
        </label>
      ))}
      {preview && plays && total}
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
      {preview && (
        <div style={{ margin: "10px 0" }}>
          <Share label="Dare a friend to beat it" path={`/c/${item.id}/test?try=${Object.values(params).join(",")}`}
            text={`I got ${score(params)} on “${item.title}” in a computed model at Last Drop Lab. Can you beat it?`} />
        </div>
      )}
      <details><summary>What this leaves out</summary><p className="muted">{model.note}</p></details>
      {model.modes.length > 0 ? <ServerRun item={item} params={params} onSaved={onSaved} /> : (
        <>
          <p role="alert">{status.error}</p>
          <button type="button" className="orange" disabled={status.busy} onClick={() => gate(save)}>
            {status.busy ? "Saving…" : "Save my result →"}
          </button>
        </>
      )}
      </div>
      </div>
      {part && (
        <details style={{ marginTop: 14 }}>
          <summary>Build it and test it for real</summary>
          <p className="muted">{part.help}</p>
          <div className="row">
            <button type="button" className="mini" onClick={() => download(`${part.file}.stl`, stl(part.solid()), "model/stl")}>Download to print (STL)</button>
            <button type="button" className="mini" onClick={() => download(`${part.file}.scad`, `// Last Drop Lab, millimetres.\n${part.scad}`, "text/plain")}>Download to edit (OpenSCAD)</button>
          </div>
        </details>
      )}
    </section>
  );
}
