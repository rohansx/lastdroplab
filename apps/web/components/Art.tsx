import type { Challenge } from "../lib/api";

/* Line drawings for the eight original challenges, carried over from the prototype. */
const art = [
  "M144 47H199V75H180V65H144Z M185 82V112M195 82V111 M150 112Q181 170 224 112L293 80L289 72L220 101Q187 84 150 112Z M165 91L150 76M214 86L231 68",
  "M142 50L167 142Q196 154 226 142L243 50Z M142 50C142 27 243 27 243 50S142 73 142 50 M155 68L173 135M230 68L215 135 M257 69Q238 98 257 100Q276 98 257 69Z",
  "M125 116Q103 45 184 34Q251 31 265 105L231 145H142Z M131 84Q178 89 229 65L257 100Q200 132 138 112Z M152 96L160 92M186 104L196 97M213 88L218 85",
  "M98 92L185 39L290 87L201 145Z M120 92L186 51L269 88L201 133Z M160 91L193 73L230 89L196 110Z M178 92L200 80M191 98L213 86",
  "M149 63L184 32L208 56L258 137L235 148L181 73L161 78Z M145 72L123 104M155 83L142 127M172 87L168 141",
  "M190 90Q83 90 109 47Q124 25 190 90Q235 0 266 48Q278 73 190 90Q243 170 182 153Q155 142 190 90Z M180 90A11 11 0 1 0 202 90A11 11 0 1 0 180 90",
  "M130 83H251L240 143H145Z M130 94H104V106H135M251 94H275V106H247 M145 83Q118 52 166 61Q193 12 209 57Q253 40 240 83Z",
  "M144 104A46 46 0 1 0 236 104A46 46 0 1 0 144 104M115 105Q123 22 211 43M190 104L242 50M113 119L85 131",
];
/* One isometric tile icon per category for everything else. */
const icons = [
  "M-44 -24Q-37 36 35 0L44 -24Z M-44 -24A44 14 0 1 0 44 -24A44 14 0 1 0 -44 -24 M0 -23L47 -64",
  "M0 -68Q-57 3 0 11Q57 3 0 -68 M-14 -20Q-19 -9 -6 -4",
  "M-35 -28L0 -60L35 -28V0L0 19L-35 0Z M0 19V-14L35 -28M0 -14L-35 -28",
  "M-47 -21Q0 -86 47 -21L0 -10Z M0 -10V8Q0 28 -14 11M0 -51V-62",
  "M-32 -22H32M0 -54V10",
];
export const groups = ["Kitchen", "Bathroom", "Home", "Outdoors", "Other"];
const tints = ["#cde6fa", "#ffd4b9", "#cee5ce", "#ddd6f5", "#ffe594"];

/** Stable pseudo-index so member briefs keep the same colour on every render. */
function index(c: Pick<Challenge, "id" | "legacy">) {
  if (c.legacy) return c.legacy - 1;
  let n = 0;
  for (const ch of c.id) n = (n * 31 + ch.charCodeAt(0)) % 997;
  return 8 + n;
}

export function tint(c: Pick<Challenge, "id" | "legacy">) {
  return tints[index(c) % 5];
}

export default function Art({ item }: { item: Pick<Challenge, "id" | "legacy" | "category"> }) {
  const n = index(item);
  const group = Math.max(0, groups.indexOf(item.category));
  return (
    <svg viewBox="0 0 380 178" aria-hidden="true">
      <ellipse cx="193" cy="151" rx="83" ry="6" opacity=".08" />
      {n < 8 ? (
        <path d={art[n]} stroke="#172a31" strokeWidth="3" fill="#ffffff85" strokeLinejoin="round" strokeLinecap="round" />
      ) : (
        <g transform="translate(190 98)" stroke="#172a31" strokeWidth="2.4" strokeLinejoin="round" fill="none">
          <path fill="#fff9" d="M-85 0L0 -42L85 0V12L0 54L-85 12Z" />
          <path fill="#fffe" d="M-85 0L0 42L85 0M0 42V54" />
          <path fill="white" d={icons[group]} />
        </g>
      )}
      {item.legacy && (
        <text x="303" y="153" fontFamily="monospace" fontSize="12">
          FIG {String(item.legacy).padStart(3, "0")}
        </text>
      )}
    </svg>
  );
}
