"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Share } from "../workbench/Share";
import { pour } from "./engine";
import Slice from "./Slice";
import { DROPS_EACH, WIDTHS, against } from "./splash";
import { DROP, bowlSide } from "./water";
import type { Pour } from "./worker";

const ASK = "What shape of toilet doesn’t splash back?";
const USUAL = 70, HIGH = 0.38;
const NAMES = ["Very narrow", "Usual", "Wider", "Wide", "Very wide"];
const sceneOf = (width: number) => ({ wide: DROP.wide, high: HIGH, wall: (y: number) => bowlSide(width / 1000, y), radius: DROP.ball, drop: 0.003 });

/** A ball dropped into two bowls of simulated water. The picture is one drop; the answer is the average of many. */
export default function Plop({ challenge }: { challenge: string }) {
  const sent = Number(useSearchParams().get("set"));                   // the width in a friend’s link
  const [width, setWidth] = useState(WIDTHS.includes(sent) ? sent : 160);
  const [shown, setShown] = useState<{ width: number; pours: [Pour, Pour] } | null>(null);
  const [problem, setProblem] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [turn, setTurn] = useState(0);
  const [usual] = useState(() => new Map<number, Promise<Pour>>());      // each width is worked out once
  useEffect(() => setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  useEffect(() => {
    let stale = false;
    const get = (w: number) => usual.get(w) ?? usual.set(w, pour("drop", w)).get(w)!;
    Promise.all([get(USUAL), get(width)])
      .then((pours) => { if (!stale) { setShown({ width, pours }); setTurn((t) => t + 1); setProblem(false); } })
      .catch(() => { usual.clear(); if (!stale) setProblem(true); });
    return () => { stale = true; };
  }, [width, usual]);
  const scenes = useMemo(() => [sceneOf(USUAL), sceneOf(shown?.width ?? USUAL)], [shown?.width]);
  const [least, most] = against(width, USUAL), less = most < 0;
  return (
    <section className="callout model" aria-label="Model">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>{ASK}</h3>
        <span className="tag">Simulation · not measured</span>
      </div>
      <div className="stage" aria-busy={shown?.width !== width && !problem}>
        <div className="viewer pair">
          {shown && [0, 1].map((i) => (
            <Slice key={i} pour={shown.pours[i]} scene={scenes[i]} playing={playing} turn={turn} mine={i === 1}
              label={`A ball dropping into ${i ? "your" : "the usual"} bowl, ${i ? shown.width : USUAL} mm wide at the bottom, seen from the side.`} />
          ))}
          <div className="key"><span>Usual</span><span className="mine">Yours</span></div>
          {!shown && !problem && <p className="wait">Filling the bowls…</p>}
          {problem && <p className="wait" role="status">The water engine did not start on this device. The answer below still holds.</p>}
        </div>
        <div className="row" role="group" aria-label="Width of the bottom of the bowl">
          {WIDTHS.map((w, i) => <button key={w} type="button" className="pill" aria-pressed={w === width} onClick={() => setWidth(w)}>{NAMES[i]}</button>)}
          <span style={{ flex: 1 }} />
          <button type="button" className="mini" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
          <button type="button" className="mini" onClick={() => { setPlaying(true); setTurn(turn + 1); }}>↻ Again</button>
        </div>
        <p className="answer" role="status">
          <b className={width === USUAL ? "" : less ? "good" : "bad"}>
            {width === USUAL ? "This is the usual bowl." : `${less ? "Smaller" : "Bigger"} splash: ${Math.abs(least)} to ${Math.abs(most)}% ${less ? "lower" : "higher"}.`}
          </b>
          {" "}{width} mm across the bottom, usual {USUAL} mm. From {DROPS_EACH} simulated drops in each, {DROPS_EACH / 3} at each of three levels of detail.
        </p>
        <p className="muted">The water is worked out live in your browser and slowed down. One drop can go either way, so the answer comes from the average.</p>
      </div>
      <div style={{ margin: "10px 0" }}><Share label="Send this to a friend" path={`/c/${challenge}/test?set=${width}`} text={ASK} /></div>
      <details>
        <summary>What this leaves out</summary>
        <p className="muted">
          This is a flat slice, not a round bowl, so water cannot escape around the ball. That may make narrow bowls look worse than they are. In someone
          else’s 3D version of the same idea, the winning shape did no better than a standard bowl. The three grid sizes we ran agree that wider splashes
          less, but not on by how much, so we give a range. They disagree about how deep the water should be, so we make no claim about that.
          There is no fine spray either. A real test with a clay ball would tell you more.
        </p>
      </details>
    </section>
  );
}
