"use client";
import { useEffect, useState } from "react";
import { api, inputs as words, message, type Replay as Motion } from "../../lib/api";

const SIDE = 50, TYRE = 15, BUMP = 10;   // mm, as in engine/src/main.rs
const TANK = 300, WALL = 140;            // mm, as in engine/src/water.rs; the walls are drawn a little above the water
const SLOWER: Record<string, number> = { "speed-bump/1": 10, "tanker/1": 3 };
const road = (x: number, width: number) => (x > 0 && x < width ? (BUMP / 2) * (1 - Math.cos((2 * Math.PI * x) / width)) : 0);
const line = (points: number[][]) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${(-y).toFixed(1)}`).join("");

/** One track of a recorded simulation, to scale: the ground, the wheel and the path its axle has taken so far. */
function Lane({ motion, which, at, view }: { motion: Motion; which: 0 | 1; at: number; view: [number, number, number] }) {
  const track = motion.frames[which];
  const now = Math.min(at, track.length - 1);
  const [x, y, turn] = track[now];
  const inputs = motion.params[which];
  const square = motion.template === "square-wheel/1";
  const [left, right, top] = view;
  const start = square ? track[0][0] : 0;   // both wheels set off from the same place
  const ground = square ? [[left, 0], [right, 0]]
    : Array.from({ length: 200 }, (_, i) => left + ((right - left) * i) / 199).map((gx) => [gx, road(gx, inputs.width_mm)]);
  const label = words(inputs);
  const colour = which ? "var(--blue)" : "var(--ink)";
  return (
    <figure>
      <figcaption>{which ? "This design" : "Baseline"} · {label}</figcaption>
      <svg viewBox={`${left} ${-top} ${right - left} ${top + 10}`} role="img" fill="none" strokeLinejoin="round"
        aria-label={`${which ? "This design" : "Baseline"}, ${label}: the wheel and the path of its axle`}>
        <path d={`${line(ground)}L${right} 9L${left} 9Z`} fill="var(--diagram)" />
        <path d={line(ground)} stroke="var(--ink)" />
        <path d={line(track.slice(0, now + 1).map(([px, py]) => [px - start, py]))} stroke={colour} strokeWidth="1.4" />
        <g transform={`translate(${x - start} ${-y}) rotate(${(-turn * 180) / Math.PI})`} stroke={colour}>
          {square
            ? <rect x={-SIDE / 2} y={-SIDE / 2} width={SIDE} height={SIDE} rx={inputs.corner_mm} fill="var(--card)" fillOpacity=".7" />
            : <circle r={TYRE} fill="var(--card)" fillOpacity=".7" />}
          <circle r="1.6" fill={colour} />
        </g>
      </svg>
    </figure>
  );
}

/** The braking tank, to scale. Every compartment moves alike, so the engine's one compartment is drawn in each. */
function Tank({ motion, which, at }: { motion: Motion; which: 0 | 1; at: number }) {
  const track = motion.frames[which];
  const heights = track[Math.min(at, track.length - 1)];
  const { dividers } = motion.params[which];
  const long = TANK / (dividers + 1);
  const label = `${which ? "This design" : "Baseline"} · ${words(motion.params[which])}`;
  return (
    <figure>
      <figcaption>{label}</figcaption>
      <svg viewBox={`-12 ${-WALL - 4} ${TANK + 24} ${WALL + 12}`} role="img" aria-label={`${label}: the water in the braking tank`} fill="none">
        {Array.from({ length: dividers + 1 }, (_, n) => {
          const surface = heights.map((h, i) => [n * long + (i / (heights.length - 1)) * long, h]);
          return (
            <g key={n}>
              <path d={`${line(surface)}L${(n + 1) * long} 0L${n * long} 0Z`} fill={which ? "var(--soft)" : "var(--diagram)"} />
              <path d={line(surface)} stroke={which ? "var(--blue)" : "var(--ink)"} strokeWidth="1.6" />
              {n > 0 && <path d={`M${n * long} 0V${-WALL}`} stroke="var(--ink)" />}
            </g>
          );
        })}
        <path d={`M0 -100H${TANK}`} stroke="var(--muted)" strokeDasharray="3 4" strokeWidth=".8" />
        <path d={`M0 ${-WALL}V0H${TANK}V${-WALL}`} stroke="var(--ink)" strokeWidth="2" />
      </svg>
    </figure>
  );
}

/** Plays back the motion a simulation was scored on. Nothing here is redrawn from a formula. */
export default function Replay({ run }: { run: string }) {
  const [motion, setMotion] = useState<Motion | null>(null);
  const [error, setError] = useState("");
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    api<Motion>(`/runs/${run}/replay`).then((m) => {
      setMotion(m);
      setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }).catch((e) => setError(message(e)));
  }, [run]);
  const last = motion ? Math.max(...motion.frames.map((f) => f.length)) - 1 : 0;
  const slower = motion ? SLOWER[motion.template] ?? 1 : 1;
  const pace = motion ? motion.frame_ms * slower : 0;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setAt((n) => (n >= last ? 0 : n + 1)), pace);
    return () => clearInterval(timer);
  }, [playing, last, pace]);

  if (error) return <p role="alert">{error}</p>;
  if (!motion) return <p className="muted">Loading the replay…</p>;
  const travel = Math.max(...motion.frames.map((f) => f[f.length - 1][0] - f[0][0]));
  const water = motion.template === "tanker/1";
  const view: [number, number, number] = motion.template === "square-wheel/1" ? [-40, travel + 40, 66] : [-45, 415, 52];
  return (
    <div className="replay" role="group" aria-label="Simulation replay">
      {([0, 1] as const).map((which) => water
        ? <Tank key={which} motion={motion} which={which} at={at} />
        : <Lane key={which} motion={motion} which={which} at={at} view={view} />)}
      {water && <p className="muted">The tank was rolling to the right, then brakes. The dashed line is the water at rest.</p>}
      <div className="row">
        <button type="button" className="mini" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
        <input type="range" min={0} max={last} value={at} aria-label="Position in the replay"
          onChange={(e) => { setPlaying(false); setAt(+e.target.value); }} />
      </div>
      <p className="muted">
        {motion.case}, as {water ? "Salva" : "Rapier"} computed it, to scale{slower > 1 && `, ${slower} times slower than life`}. A simulation, not a film of a real test.
      </p>
    </div>
  );
}
