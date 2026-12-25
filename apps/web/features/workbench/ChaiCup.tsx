"use client";
import { useState } from "react";
import { DRINK, curve, depth } from "./cooling";

type Inputs = Record<string, number>;
const ROOM = 25, W = 300, H = 150, LEFT = 30, TOP = 8;   // the chart's middle room, and its plot area
const HOT = 90, COOL = 55;

/** The cup in section, to scale: 200 ml fills a wide cup less deep. */
export function Section({ p }: { p: Inputs }) {
  const r = p.mouth_mm / 2, w = p.wall_mm, deep = depth(p.mouth_mm);
  return (
    <svg viewBox="-62 -120 124 126" role="img" fill="none" strokeLinejoin="round"
      aria-label={`Your cup in section: ${p.mouth_mm} mm wide inside, ${w} mm walls, tea ${Math.round(deep)} mm deep`}>
      <path d="M-62 0H62" stroke="var(--line)" />
      <rect x={-r} y={-w - deep} width={2 * r} height={deep} fill="var(--soft)" />
      <path d={`M${-r - w} ${-w - deep - 6}V0H${r + w}V${-w - deep - 6}H${r}V${-w}H${-r}V${-w - deep - 6}Z`}
        fill={p.warm_c ? "var(--warn)" : "var(--card)"} stroke="var(--ink)" strokeWidth="1.2" />
      <path d={`M${-r} ${-w - deep}H${r}`} stroke="var(--blue)" strokeWidth="1.2" />
    </svg>
  );
}

/** The design's cup, and its tea cooling beside the baseline's in a 25 °C room. */
export default function ChaiCup({ params, baseline }: { params: Inputs; baseline: Inputs }) {
  const [at, setAt] = useState<number | null>(null);
  const lines = [
    { name: "Usual cup", points: curve(baseline, ROOM), colour: "var(--ink)", dash: "5 4" },
    { name: "Your cup", points: curve(params, ROOM), colour: "var(--blue)", dash: undefined },
  ];
  const longest = Math.max(...lines.map((l) => l.points.at(-1)![0]));
  const span = Math.ceil(longest / 5) * 5;
  const x = (minutes: number) => LEFT + (minutes / span) * (W - LEFT);
  const y = (t: number) => TOP + ((HOT - t) / (HOT - COOL)) * H;
  const reading = (points: [number, number][], minutes: number) => points.find(([m]) => m >= minutes)?.[1];
  const says = lines.map((l) => {
    const t = at === null ? undefined : reading(l.points, at);
    return at === null ? `${l.points.at(-1)![0].toFixed(1)} min to ${DRINK} °C` : t === undefined ? `below ${DRINK} °C` : `${t.toFixed(0)} °C`;
  });
  return (
    <div className="chai">
      <figure>
        <Section p={params} />
        <figcaption>{params.warm_c ? "Warmed first" : "Cold cup"}</figcaption>
      </figure>
      <figure>
        <svg viewBox={`0 0 ${W + 6} ${H + 28}`} role="img" fontSize="10" fill="var(--muted)"
          aria-label={`Tea temperature in a ${ROOM} °C room. ${lines.map((l) => `${l.name}: ${l.points.at(-1)![0].toFixed(1)} minutes to ${DRINK} °C`).join(". ")}`}
          onPointerLeave={() => setAt(null)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const m = ((((e.clientX - box.left) / box.width) * (W + 6) - LEFT) / (W - LEFT)) * span;
            setAt(m < 0 || m > span ? null : m);
          }}>
          {[90, 80, 70, 60].map((t) => (
            <g key={t}>
              <path d={`M${LEFT} ${y(t)}H${W}`} stroke="var(--line)" strokeWidth={t === DRINK ? 1.2 : 0.5} />
              <text x={LEFT - 5} y={y(t) + 3} textAnchor="end">{t}°</text>
            </g>
          ))}
          {Array.from({ length: span / 5 + 1 }, (_, i) => i * 5).map((m) => (
            <text key={m} x={x(m)} y={H + 22} textAnchor={m === span ? "end" : "middle"}>{m}{m === span && " min"}</text>
          ))}
          {at !== null && <path d={`M${x(at)} ${TOP}V${H + TOP}`} stroke="var(--muted)" strokeWidth=".7" />}
          {lines.map((l) => (
            <g key={l.name}>
              <path d={l.points.map(([m, t], i) => `${i ? "L" : "M"}${x(m).toFixed(1)} ${y(t).toFixed(1)}`).join("")}
                fill="none" stroke={l.colour} strokeWidth="2" strokeDasharray={l.dash} />
              <circle cx={x(l.points.at(-1)![0])} cy={y(DRINK)} r="4" fill={l.colour} stroke="var(--card)" strokeWidth="2" />
            </g>
          ))}
        </svg>
        <figcaption>
          {lines.map((l, i) => (
            <span key={l.name}>
              <svg width="22" height="8" aria-hidden><path d="M0 4H22" stroke={l.colour} strokeWidth="2" strokeDasharray={l.dash} /></svg>
              {" "}{l.name} <b>{says[i]}</b>
            </span>
          ))}
          <span className="muted">{at === null ? `Example room · ${ROOM} °C` : `Example room · ${ROOM} °C, after ${at.toFixed(1)} min`}</span>
        </figcaption>
      </figure>
    </div>
  );
}
