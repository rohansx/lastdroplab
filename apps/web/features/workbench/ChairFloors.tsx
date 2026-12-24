import { FLOORS, TURNS, gap, height } from "./chair";

const FOOT = 40, STEADY = 0.1;   // drawing units from the middle to a foot; mm, about the thickness of a sheet of paper
const GRID = Array.from({ length: 121 }, (_, i) => [((i % 11) - 5) * 10, (Math.floor(i / 11) - 5) * 10]);

/** Each floor from above: bigger dots are higher ground. Solid feet stand on the floor; the blue pair takes turns in the air. */
export default function ChairFloors({ params }: { params: Record<string, number> }) {
  return (
    <>
    <div className="floors">
      {FLOORS.map((floor, i) => {
        const turn = params[TURNS[i]];
        const lift = gap(floor, turn);
        const steady = Math.abs(lift) < STEADY;
        const heights = GRID.map(([x, y]) => height(floor, (Math.atan2(y, x) * 180) / Math.PI, Math.hypot(x, y) / FOOT));
        const low = Math.min(...heights), range = Math.max(...heights) - low;
        const name = `Floor ${"ABC"[i]}`;
        const says = steady ? "steady" : `rocks ${Math.abs(lift).toFixed(1)} mm`;
        return (
          <figure key={name}>
            <svg viewBox="-56 -56 112 112" role="img" aria-label={`${name} from above, chair turned ${turn} degrees: ${says}`}>
              {GRID.map(([x, y], n) => <circle key={n} cx={x} cy={y} r={0.4 + (2.6 * (heights[n] - low)) / range} fill="var(--line)" />)}
              <g transform={`rotate(${turn})`} stroke="var(--ink)">
                <path d={`M${FOOT} 0L0 ${FOOT}L${-FOOT} 0L0 ${-FOOT}Z`} fill="var(--card)" fillOpacity=".75" />
                {[0, 1, 2, 3].map((foot) => {
                  const down = steady || (foot % 2 === 0) === lift > 0;
                  const a = (foot * Math.PI) / 2;
                  return <circle key={foot} cx={FOOT * Math.cos(a)} cy={FOOT * Math.sin(a)} r="5"
                    fill={down ? "var(--ink)" : "var(--soft)"} stroke={down ? "var(--ink)" : "var(--blue)"} strokeWidth="1.6" />;
                })}
              </g>
            </svg>
            <figcaption>{name} · <b>{says}</b></figcaption>
          </figure>
        );
      })}
    </div>
    <p className="muted">Seen from above. Bigger dots are higher ground. Black feet stand on the floor and blue feet lift.</p>
    </>
  );
}
