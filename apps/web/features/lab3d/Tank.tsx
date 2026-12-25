"use client";
import { useEffect, useMemo, useState } from "react";
import { pour } from "./engine";
import Slice from "./Slice";
import { CAR } from "./water";
import type { Pour } from "./worker";

const NAMES = ["Soft brake", "Normal", "Hard brake"];
const CLOSE = 1.5;      // mm. The engine is checked to this against wave theory, so a smaller difference means nothing.
const sceneOf = (dividers: number) => ({ wide: CAR.long, high: CAR.high, drop: 0.0025, tanks: dividers + 1 });

/** A braking tank of simulated water, open and with your dividers. */
export default function Tank({ dividers }: { dividers: number }) {
  const [which, setWhich] = useState(2);
  const [shown, setShown] = useState<{ dividers: number; which: number; pours: [Pour, Pour] } | null>(null);
  const [problem, setProblem] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [turn, setTurn] = useState(0);
  const [done] = useState(() => new Map<string, Promise<Pour>>());       // each tank is worked out once
  useEffect(() => setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  useEffect(() => {
    let stale = false;
    const get = (d: number) => done.get(`${d} ${which}`) ?? done.set(`${d} ${which}`, pour("tank", d, which)).get(`${d} ${which}`)!;
    const timer = setTimeout(() => {          // wait for the slider to stop
      Promise.all([get(0), get(dividers)])
        .then((pours) => { if (!stale) { setShown({ dividers, which, pours }); setTurn((t) => t + 1); setProblem(false); } })
        .catch(() => { done.clear(); if (!stale) setProblem(true); });
    }, 200);
    return () => { stale = true; clearTimeout(timer); };
  }, [dividers, which, done]);
  const scenes = useMemo(() => [sceneOf(0), sceneOf(shown?.dividers ?? 0)], [shown?.dividers]);
  const [usual, yours] = shown?.pours.map((p) => p.value) ?? [0, 0], less = usual - yours;
  return (
    <div className="stage" aria-busy={(shown?.dividers !== dividers || shown.which !== which) && !problem}>
      <div className="viewer pair">
        {shown && [0, 1].map((i) => (
          <Slice key={i} pour={shown.pours[i]} scene={scenes[i]} playing={playing} turn={turn} mine={i === 1}
            label={`A braking tank with ${i ? shown.dividers : 0} dividers, seen from the side. The front is on the right.`} />
        ))}
        <div className="key"><span>Usual</span><span className="mine">Yours</span></div>
        {!shown && !problem && <p className="wait">Filling the tanks…</p>}
        {problem && <p className="wait" role="status">The water engine did not start on this device. You can still run it on the lab’s computers.</p>}
      </div>
      <div className="row" role="group" aria-label="How hard it brakes">
        {NAMES.map((name, i) => <button key={name} type="button" className="pill" aria-pressed={i === which} onClick={() => setWhich(i)}>{name}</button>)}
        <span style={{ flex: 1 }} />
        <button type="button" className="mini" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
        <button type="button" className="mini" onClick={() => { setPlaying(true); setTurn(turn + 1); }}>↻ Again</button>
      </div>
      {shown && (
        <p className="answer" role="status">
          <b className={less > CLOSE ? "good" : ""}>{less > CLOSE ? `Calmer: the water climbs ${Math.round(less)} mm less.` : "No real difference."}</b>
          {" "}Usual about {Math.round(usual)} mm up the front wall, yours about {Math.round(yours)} mm.
        </p>
      )}
      <p className="muted">Worked out live in your browser by the lab’s own water engine, and slowed down. The front of the tank is on the right. Heights are good to about {CLOSE} mm.</p>
    </div>
  );
}
