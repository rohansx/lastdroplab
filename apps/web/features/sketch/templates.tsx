import type { ReactNode } from "react";
import { BLUE, INK, PAPER } from "./scene";

/** Ids of the per-figure patterns and filters. Each mounted figure has its own, so two cards never share one. */
export type Ids = { hatch: string; cross: string; rough: string; tip: string };
export const ref = (id: string) => `url(#${id})`;

/** Hatch patterns, the seeded hand-drawn wobble and the annotation arrowhead. */
export function Defs({ ids, seed, dense = true }: { ids: Ids; seed: number; dense?: boolean }) {
  return (
    <defs>
      <pattern id={ids.hatch} width={dense ? 5 : 7} height={dense ? 5 : 7} patternUnits="userSpaceOnUse" patternTransform="rotate(29)">
        <path d="M0 0V7" stroke={INK} strokeWidth="1.7" />
      </pattern>
      <pattern id={ids.cross} width={dense ? 4 : 6} height={dense ? 4 : 6} patternUnits="userSpaceOnUse" patternTransform="rotate(68)">
        <path d="M0 0V6" stroke={INK} strokeWidth="1.1" />
      </pattern>
      <filter id={ids.rough} x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency=".066" numOctaves="3" seed={seed} result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.8" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <marker id={ids.tip} orient="auto" refX="8" refY="4" markerWidth="9" markerHeight="8">
        <path d="M0 1L8 4L1 7" stroke={BLUE} fill="none" />
      </marker>
    </defs>
  );
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * An exact angle mark: a level reference, a ray at the angle, the arc between them and the label.
 * It is never passed through the wobble filter, so what it shows is the number it was given.
 */
export function AngleArc({ x, y, deg, length, from = 0, note }: { x: number; y: number; deg: number; length: number; from?: number; note?: boolean }) {
  const a = rad(from - deg), b = rad(from), r = length * 0.42;
  const at = (t: number, d: number) => `${(x + d * Math.cos(t)).toFixed(1)} ${(y + d * Math.sin(t)).toFixed(1)}`;
  const mid = (a + b) / 2;
  return (
    <g stroke={BLUE} fill="none" strokeWidth="1.4">
      <path strokeDasharray="5 4" d={`M${x} ${y}L${at(b, length)}M${x} ${y}L${at(a, length)}`} />
      {deg > 0 && <path d={`M${at(b, r)}A${r} ${r} 0 0 0 ${at(a, r)}`} />}
      <text className={note === false ? undefined : "pen"} stroke="none" fill={BLUE}
        x={x + (r + 26) * Math.cos(mid)} y={y + (r + 26) * Math.sin(mid) + 7} textAnchor="middle">{deg}°</text>
    </g>
  );
}

type Draw = (p: Record<string, number>, ids: Ids, full: boolean) => ReactNode;
const body = (ids: Ids, children: ReactNode) => (
  <g filter={ref(ids.rough)} stroke="#282923" fill="#faf9f1" strokeLinejoin="round" strokeWidth="2.1">{children}</g>
);

/** Full figures use a 640 × 345 canvas, cards 380 × 185. A template may draw both or only the card. */
export const DRAW: Record<string, { full?: boolean; draw: Draw }> = {
  "paper-dart": {
    full: true,
    draw: (p, ids, full) => full ? (
      <>
        <g fill="none" stroke={BLUE} strokeWidth="1.6" filter={ref(ids.rough)}>
          <path className="dash" strokeDasharray="7 6" d="M6 296Q167 283 135 223C104 166 20 237 100 254Q164 270 240 212" />
          <path d="M111 117Q97 74 168 65M121 117L110 126L99 112" />
          <path markerEnd={ref(ids.tip)} d="M385 299Q361 294 324 256" />
          <path markerEnd={ref(ids.tip)} d="M440 49Q391 47 362 104" />
        </g>
        {/* Drawn at an 18° pitch; other angles rotate it about the launch anchor. The paper texture stays put. */}
        <g className="turn" transform={`rotate(${18 - p.launchDeg} 330 166)`} stroke="#20261f" strokeLinejoin="round" filter={ref(ids.rough)} strokeWidth="2">
          <path d="M106 136L555 83L212 202Z" fill={PAPER} />
          <path d="M106 136L212 201L224 184L555 83Z" fill={ref(ids.cross)} />
          <path d="M213 201L218 278L555 83Z" fill={ref(ids.hatch)} />
          <path d="M218 278L255 180L555 83Z" fill="#323532" />
          <path d="M235 180L555 83L323 272Z" fill="#fffef9" />
          <path d="M235 180L555 83L313 209Z" fill={ref(ids.cross)} strokeWidth="1" />
          <path d="M235 180L319 267L310 239L251 189Z" fill={ref(ids.hatch)} strokeWidth=".9" />
          <path d="M106 136L210 199L218 278M326 270L555 83L108 137M218 278L237 183M149 132L243 162L555 83M133 150L398 104M260 204L534 95" fill="none" strokeWidth="1" />
          <path d="M208 180L538 89M314 260L549 88" fill="none" strokeDasharray="6 5" strokeWidth="1.2" />
        </g>
        <AngleArc x={453} y={189} deg={p.launchDeg} length={148} />
        <text className="pen" x={166} y={64} transform="rotate(-6 166 64)">A4 · 80 gsm</text>
        <text className="pen" x={445} y={54} transform="rotate(4 445 54)">fold line</text>
        <text className="pen" x={386} y={311}>wingtip</text>
      </>
    ) : body(ids, (
      <g transform={`rotate(${18 - p.launchDeg} 190 95)`}>
        <path d="M79 79L297 35L189 146L151 108L135 149L131 105Z" />
        <path d="M131 105L297 35L151 108L135 149Z" fill={ref(ids.hatch)} />
      </g>
    )),
  },
  pendulum: {
    draw: (p, ids) => {
      const x = 190 + 118 * Math.sin(rad(p.angleDeg)), y = 26 + 118 * Math.cos(rad(p.angleDeg));
      return (
        <>
          {body(ids, (
            <>
              <path d="M120 12H260V26H120Z" fill={ref(ids.hatch)} />
              <path d={`M190 26L${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" />
              <circle cx={x} cy={y} r="17" fill={ref(ids.cross)} />
            </>
          ))}
          <AngleArc x={190} y={26} deg={p.angleDeg} length={100} from={90} note={false} />
        </>
      );
    },
  },
  "spoon-splash": {
    draw: (_, ids) => body(ids, (
      <>
        <path d="M130 0H208V54H181V22H130Z" /><path d="M181 50H208V58H181Z" fill={ref(ids.hatch)} />
        <path d="M139 115Q160 179 227 128L327 77Q339 67 323 67L221 113Z" /><ellipse cx="183" cy="117" rx="45" ry="12" />
        <path d="M149 118Q188 103 216 117Q186 125 149 118Z" fill={ref(ids.cross)} />
        <path stroke={BLUE} fill="none" d="M188 58V115M195 60L193 115M202 59L197 114Q174 58 127 82M191 112Q221 64 250 96M190 112Q139 78 112 98M201 112Q238 87 267 105M121 66L113 58M249 74L256 67" />
      </>
    )),
  },
  "chai-biscuit": {
    draw: (_, ids) => body(ids, (
      <>
        <path d="M242 88C311 60 296 137 245 133" strokeWidth="14" /><path d="M242 88C311 60 296 137 245 133" stroke="#f8f6ef" strokeWidth="9" />
        <path d="M124 78Q134 182 184 164Q236 169 249 78Z" fill={ref(ids.cross)} /><path d="M136 83Q150 157 196 161Q234 159 249 78Z" />
        <ellipse cx="186" cy="79" rx="63" ry="19" /><ellipse cx="186" cy="83" rx="55" ry="13" fill={ref(ids.hatch)} />
        <g transform="rotate(-24 178 68)">
          <rect x="151" y="12" width="54" height="78" rx="6" fill="#e9dbbc" />
          <rect x="156" y="18" width="44" height="66" rx="4" fill="none" strokeDasharray="3 2" />
          <path d="M166 33H190M166 46H190M166 59H190M166 72H190" strokeWidth="4" strokeLinecap="round" strokeDasharray=".1 12" />
        </g>
        <path fill="none" stroke={BLUE} d="M223 65q-20 -14 -7 -25t-3 -22M236 52q-10 -13 -1 -18" />
      </>
    )),
  },
  "cup-tilt": {
    draw: (_, ids) => body(ids, (
      <>
        <g transform="rotate(17 202 147)">
          <path d="M149 55L163 146Q195 160 230 146L245 55Z" fill={ref(ids.cross)} /><path d="M168 62L183 151Q210 155 230 146L245 55Z" />
          <ellipse cx="197" cy="55" rx="48" ry="12" /><ellipse cx="197" cy="55" rx="40" ry="7" fill={ref(ids.hatch)} />
          <path d="M102 147H299" strokeWidth="4" /><path d="M196 66V143" strokeDasharray="5 5" />
        </g>
        <path stroke={BLUE} d="M110 149H300M222 21V151" strokeDasharray="6 5" /><circle cx="222" cy="89" r="5" fill={BLUE} />
      </>
    )),
  },
  "fan-blades": {
    draw: (_, ids) => body(ids, (
      <>
        <path d="M183 90Q49 110 96 47Q119 30 183 90Q242 -10 275 48Q289 72 183 90Q254 183 184 160Q159 150 183 90Z" fill={ref(ids.cross)} />
        <circle cx="183" cy="90" r="18" />
      </>
    )),
  },
  "square-wheel": {
    draw: (_, ids) => body(ids, (
      <g transform="rotate(-22 195 92)">
        <rect x="138" y="36" width="114" height="114" fill={ref(ids.hatch)} /><rect x="149" y="46" width="94" height="94" />
        <circle cx="195" cy="92" r="16" fill={ref(ids.cross)} /><path d="M149 46L241 139M241 46L149 139" />
      </g>
    )),
  },
};
