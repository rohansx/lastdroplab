"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fmt, type ChallengeDetail } from "../../lib/api";
import { track } from "../../lib/track";
import { Section } from "../workbench/ChaiCup";
import { PREVIEW, mean, packed, score, unitOf, type Inputs } from "../workbench/score";
import { Share } from "../workbench/Share";

const MAIN = "warm_c";          // the one control on the first screen; the rest wait behind "Change the cup"
const READY = 3_000;            // ms from opening the page until the slider works
const FAST = 10_000;            // ms from opening the page

/** One question a visitor can answer before reading anything. The score is the same calculation the Test page uses. */
export default function ChaiHero({ item, id }: { item: ChallengeDetail | null; id: string }) {
  const model = item?.model, predict = model && PREVIEW[model.template];
  const unit = item?.protocol?.unit ?? "min";
  const [params, setParams] = useState<Inputs>(() => ({ ...model?.baseline }));
  const picked = useRef(new Set<string>());
  useEffect(() => {
    track("home_opened", id);
    if (performance.now() < READY) track("home_ready_fast", id);   // effects run once the slider answers to touch
  }, [id]);

  /** Count a setting once the visitor lets go of the slider, not every step it passes. */
  function commit() {
    if (!model) return;
    const now = packed(model, params);
    if (now === packed(model, model.baseline) || picked.current.has(now)) return;
    picked.current.add(now);
    if (picked.current.size === 2) track("home_replayed", id);
    if (picked.current.size > 1) return;
    track("home_changed", id);
    if (performance.now() < FAST) track("home_changed_fast", id);
  }
  if (!model || !predict) {
    return (
      <p className="callout">
        The cup did not load. <Link href={`/c/${id}/test`}>Open the chai test →</Link>
      </p>
    );
  }
  const gained = mean(predict(params)) - mean(predict(model.baseline));
  const changed = packed(model, params) !== packed(model, model.baseline);
  const slider = (key: string, label: string) => {
    const spec = model.inputs[key];
    return (
      <label key={key}>
        {label} <b>{key === MAIN && !params[key] ? "no, room temperature" : `${params[key]}${unitOf(spec.unit)}${key === MAIN ? " above the room" : ""}`}</b>
        <input type="range" min={spec.min} max={spec.max} step={spec.step} value={params[key]}
          onChange={(e) => setParams({ ...params, [key]: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} />
      </label>
    );
  };
  return (
    <div className="model taste" role="region" aria-label="Chai cup">
      <div className="cup"><Section p={params} /></div>
      <div className="move">
        {slider(MAIN, "Warm the cup first:")}
        <p className="big" role="status">
          {score(model.template, params, unit)} <small>above 60 °C</small>
          {changed && (
            <small className={gained < 0 ? "bad" : "good"}>
              {" "}{Math.abs(gained) < 0.05 ? "no real difference" : `${fmt(Math.abs(gained))} ${unit} ${gained > 0 ? "longer" : "shorter"} than the usual cup`}
            </small>
          )}
        </p>
        <p className="muted">Model estimate · average of three room temperatures</p>
      </div>
      <div className="after">
        {changed && (
          <div className="row">
            <Share label="Challenge a friend" path={`/c/${id}/test?try=${packed(model, params)}`}
              text={`I kept chai hot for ${score(model.template, params, unit)} in a computed model at Last Drop Lab. Can your cup beat it?`} />
            <Link className="btn" href={`/c/${id}/test?set=${packed(model, params)}#real-test`}>Try it with a real mug</Link>
          </div>
        )}
        <details>
          <summary>Change the cup</summary>
          {Object.keys(model.inputs).filter((k) => k !== MAIN).map((k) => slider(k, `${model.inputs[k].label}:`))}
        </details>
        <div className="row">
          <Link href={`/c/${id}/test?set=${packed(model, params)}`} className="btn">See the full test →</Link>
          {changed && <button type="button" className="plain" onClick={() => setParams({ ...model.baseline })}>Reset ↺</button>}
        </div>
      </div>
    </div>
  );
}
