"use client";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, fmt, message, type ChallengeDetail, type Run } from "../../lib/api";
import { useGate } from "../../lib/auth";
import { track } from "../../lib/track";
import { playable } from "../lab3d/physics";
import { PLAIN } from "../lab3d/plain";
import Wish from "../lab3d/Wish";
import BowlStreams from "./BowlStreams";
import ChaiCup from "./ChaiCup";
import { PREVIEW, dared, mean, optimise, packed, score as scoreOf, unitOf, type Inputs } from "./score";
import ServerRun from "./ServerRun";
import { Share } from "./Share";
import { download, partFor, stl } from "./cad";

const Stage = dynamic(() => import("../lab3d/Stage"), { ssr: false, loading: () => <div className="viewer" /> });

const Tank = dynamic(() => import("../lab3d/Tank"), { ssr: false, loading: () => <div className="viewer" /> });
const Landing = dynamic(() => import("../lab3d/Landing"), { ssr: false, loading: () => <div className="viewer" /> });

const CASES: Partial<Record<string, string>> = {   // what the headline number averages over
  "chai-cooling/1": "three room temperatures", "wobbly-chair/1": "three floors", "splash-bowl/1": "three streams", "cup-tilt/1": "three tables",
  "bottle-roll/1": "three slopes", "door-slam/1": "three crooked doors", "bottle-row/1": "three taps", "pizza-flop/1": "three slices", "chai-walk/1": "three walking speeds",
};

/** Sliders for a challenge's reviewed model. Saving posts the inputs; the server computes and stores the result. */
export default function Model({ item, onSaved }: { item: ChallengeDetail; onSaved: (run: string) => void }) {
  const model = item.model!;
  const unit = item.protocol?.unit ?? "";
  const gate = useGate();
  const plays = playable(model.template);
  // The friend's score is worked out here from their settings, so a link cannot claim a score its design does not get.
  const query = useSearchParams();
  const target = dared(model, query.get("try"));
  const given = dared(model, query.get("set"));      // settings carried over from the homepage
  const [params, setParams] = useState<Inputs>(() => target ? { ...model.baseline } : given ? given :   // a dare starts from the bottom
    PLAIN[model.template] ? PLAIN[model.template].ideas[0].params :      // open on something worth seeing beside the usual one
    Object.fromEntries(Object.entries(model.inputs).map(([k, s]) => {
      const base = model.baseline[k], nudged = base + 12 * s.step;   // start somewhere visibly different from the baseline
      return [k, nudged <= s.max ? nudged : base + Math.floor((s.max - base) / 2 / s.step) * s.step];
    })));
  const [status, setStatus] = useState({ error: "", busy: false });
  const preview = PREVIEW[model.template];
  const [tried, setTried] = useState(0);
  const [top, setTop] = useState(false);
  const part = partFor(model.template, params);
  const panel = useRef<HTMLElement>(null);
  const higher = item.protocol?.direction === "higher";
  const score = (p: Inputs) => scoreOf(model.template, p, unit);
  const lead = target && preview ? (mean(preview(params)) - mean(preview(target))) * (higher ? 1 : -1) : 0;
  useEffect(() => {   // the page loads its data first, so the browser cannot jump here by itself
    if (window.location.hash === "#model" || target) panel.current?.scrollIntoView();
    if (target) track("dare_opened", item.id);
    // A friend may already have the best score there is. Worked out after the page is drawn, because it tries every setting.
    if (target && preview) setTop(score(optimise(model, preview, higher, target).best) === score(target));
  }, []);
  function change(p: Inputs) {
    setTried(0);
    setParams(p);
    if (target) track("dare_edited", item.id);
  }

  async function save() {
    setStatus({ error: "", busy: true });
    try {
      onSaved((await api<Run>(`/challenges/${item.id}/model-runs`, "POST", { params })).id);
    } catch (e) {
      setStatus({ error: message(e), busy: false });
    }
  }
  const drawing = model.template === "chai-cooling/1" ? <ChaiCup params={params} baseline={model.baseline} />
    : model.template === "splash-bowl/1" ? <BowlStreams params={params} />
    : model.template === "tanker/1" ? <Tank dividers={params.dividers} /> : null;
  const total = preview && (
    <p className="big" aria-live="polite">
        {fmt(mean(preview(model.baseline)))}{unitOf(unit)} → {fmt(mean(preview(params)))}{unitOf(unit)}
        <small className="muted"> usual → yours, average of {CASES[model.template] ?? "every case"}{higher ? "" : ". Lower is better"}</small>
      </p>
  );
  const best = preview && (
    <div className="row">
      <button type="button" onClick={() => {
        const found = optimise(model, preview, higher, params);
        change(found.best);
        setTried(found.tried);
      }}>Find the best settings</button>
      <span className="muted" role="status">{tried > 0 && `Tried ${tried} settings. This is the model’s best, not proof about real life.`}</span>
    </div>
  );
  return (
    <section ref={panel} className="callout model" aria-label="Model" style={{ scrollMarginTop: 24 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>{PLAIN[model.template]?.ask ?? model.title}</h3>
        <span className="tag">{model.engines ? "Simulation" : "Model"} · not measured</span>
      </div>
      {target && preview && (
        <div className="callout warm">
          <p role="status" style={{ margin: 0 }}>
            <b>{score(params) === score(target) ? `You matched your friend’s ${score(target)}.${top ? " It is the best this model gives." : ""}`
              : lead > 0 ? `You beat your friend’s ${score(target)}. Dare them back.`
              : top ? `A friend got ${score(target)}, the best this model gives. Can you match it?`
              : `A friend got ${score(target)}. Can you go ${higher ? "higher" : "lower"}?`}</b>
          </p>
          <p style={{ margin: "8px 0" }}>
            Their settings: {Object.entries(model.inputs).map(([key, spec]) => `${spec.label.toLowerCase()} ${target[key]}${unitOf(spec.unit)}`).join(" · ")}
          </p>
          <div className="row">
            <button type="button" onClick={() => change(target)}>Use their settings</button>
            <button type="button" className="plain" onClick={() => { setTried(0); setParams({ ...model.baseline }); }}>Start over</button>
          </div>
        </div>
      )}
      <div className={plays || drawing ? "play" : undefined}>
      <div>
      {plays && <Stage template={model.template} params={params} baseline={model.baseline} unit={unit} higher={higher} />}
      {drawing}
      {preview && !plays && total}
      </div>
      <div>
      {PLAIN[model.template] && <Wish challenge={item.id} template={model.template} onPick={change} />}
      {Object.entries(model.inputs).map(([key, spec]) => (
        <label key={key}>
          {spec.label}: <b>{params[key]}{unitOf(spec.unit)}</b>
          <span className="muted"> · usual {model.baseline[key]}{unitOf(spec.unit)}</span>
          <input type="range" min={spec.min} max={spec.max} step={spec.step} value={params[key]}
            onChange={(e) => change({ ...params, [key]: Number(e.target.value) })} />
        </label>
      ))}
      {preview && plays && total}
      {preview && (target
        ? <details><summary>Need a hint?</summary>{best}</details>     // finding the answer yourself is the point of a dare
        : best)}
      {preview && (
        <div style={{ margin: "10px 0" }}>
          <Share label="Dare a friend to beat it" path={`/c/${item.id}/test?try=${packed(model, params)}`}
            text={`I got ${score(params)} on “${item.title}” in a computed model at Last Drop Lab. Can you beat it?`} />
        </div>
      )}
      {!preview && (
        <div style={{ margin: "10px 0" }}>
          <Share label="Send this to a friend" path={`/c/${item.id}/test?set=${packed(model, params)}`} text={PLAIN[model.template]?.ask ?? item.title} />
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
      {model.template === "splash-bowl/1" && <Landing params={params} />}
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
