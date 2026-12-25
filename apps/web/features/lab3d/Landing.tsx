"use client";
import { useEffect, useState } from "react";
import { landings } from "../workbench/bowl";
import { pour } from "./engine";
import Slice from "./Slice";
import { back } from "./splash";
import { PLATE } from "./water";
import type { Pour } from "./worker";

const NAMES = ["Weak stream", "Medium", "Strong"];
const SCENE = { left: (PLATE.wide - 0.28) / 2, wide: 0.28, high: 0.1, drop: 0.0024 };   // the stream starts just outside this view

/** A close-up of one stream meeting the bowl at the angle it lands, in simulated water. */
export default function Landing({ params }: { params: Record<string, number> }) {
  const [which, setWhich] = useState(1);
  const [shown, setShown] = useState<{ angle: number; pour: Pour } | null>(null);
  const [problem, setProblem] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [turn, setTurn] = useState(0);
  const angle = Math.max(5, Math.min(90, Math.round(landings(params)[which].angle)));
  useEffect(() => setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {          // wait for the slider to stop
      pour("stream", angle).then((p) => { if (!stale) { setShown({ angle, pour: p }); setProblem(false); } }).catch(() => { if (!stale) setProblem(true); });
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [angle]);
  return (
    <div className="stage" aria-busy={shown?.angle !== angle && !problem} style={{ marginTop: 14 }}>
      <div className="viewer close">
        {shown && <Slice pour={shown.pour} scene={SCENE} playing={playing} turn={turn} mine label={`Close-up of a stream meeting the surface at ${shown.angle} degrees.`} />}
        {!shown && !problem && <p className="wait">Turning on the water…</p>}
        {problem && <p className="wait" role="status">The water engine did not start on this device. The angles still work.</p>}
      </div>
      <div className="row" role="group" aria-label="Which stream">
        {NAMES.map((name, i) => <button key={name} type="button" className="pill" aria-pressed={i === which} onClick={() => setWhich(i)}>{name}</button>)}
        <span style={{ flex: 1 }} />
        <button type="button" className="mini" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
        <button type="button" className="mini" onClick={() => { setPlaying(true); setTurn(turn + 1); }}>↻ Again</button>
      </div>
      <p className="answer" role="status">
        <b>About {Math.round(back(angle) * 100)}% turns back towards you.</b> This stream lands at {angle}°. Head-on, half of it would.
      </p>
      <p className="muted">
        A close-up where the stream lands, with the surface laid flat. The water is simulated live in your browser; the percentage is the textbook answer
        for a flat sheet of water. The engine comes within 5 points of it from 60° up. Below that it shows too little, by about 10 points at worst. Neither includes droplets.
      </p>
    </div>
  );
}
