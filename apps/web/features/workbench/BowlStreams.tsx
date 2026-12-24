import { GENTLE, HIGH, LONG, SPEEDS, drop, landings, shape } from "./bowl";

const NAMES = ["Weak", "Medium", "Strong"];

/** The bowl from the side, to scale, with the three streams landing in it. */
export default function BowlStreams({ params }: { params: Record<string, number> }) {
  const { depth } = shape(params);
  const hits = landings(params);
  const says = hits.map((hit, i) => `${NAMES[i]} stream lands at ${Math.round(hit.angle)}°`).join(", ");
  return (
    <figure className="replay">
      <svg viewBox="-24 -20 370 490" style={{ maxHeight: 340 }} role="img" aria-label={`Bowl from the side. ${says}.`}>
        <path d={`M${depth.map((d, i) => `${i / 2} ${HIGH + d}`).join("L")}V20`} fill="none" stroke="var(--ink)" strokeWidth="4" strokeLinejoin="round" />
        <path d="M-24 0H0" stroke="var(--ink)" strokeWidth="9" />
        {hits.map((hit, i) => {
          const gentle = hit.angle <= GENTLE;
          const path = Array.from({ length: 41 }, (_, n) => (hit.x * n) / 40).map((x) => `${x.toFixed(1)} ${drop(SPEEDS[i], x).toFixed(1)}`);
          return (
            <g key={NAMES[i]}>
              <path d={`M${path.join("L")}`} fill="none" stroke="var(--blue)" strokeWidth={2 + i} strokeOpacity=".75" />
              <circle cx={hit.x} cy={hit.y} r="7" fill={gentle ? "var(--blue)" : "var(--card)"} stroke="var(--blue)" strokeWidth="3" />
            </g>
          );
        })}
      </svg>
      <figcaption>
        {hits.map((hit, i) => (
          <span key={NAMES[i]} style={{ display: "block" }}>
            {NAMES[i]} stream: <b>{Math.round(hit.angle)}°</b> {hit.angle <= GENTLE ? "gentle" : "too steep"}
          </span>
        ))}
        {hits.every((hit) => hit.angle <= GENTLE) && <b className="blue">All three land gently.</b>}
        <span className="muted" style={{ display: "block" }}>Seen from the side, to scale. Filled dots land at {GENTLE}° or less, the angle a 2025 study found keeps splashing low.</span>
      </figcaption>
    </figure>
  );
}
