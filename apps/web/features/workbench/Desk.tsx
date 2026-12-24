"use client";
import { useEffect, useState } from "react";

import { label, stations, type Station } from "./stations";

// Grid positions: Brief (0,0), Test (0,1), Results (1,0), Discuss (1,1).
const grid: [number, number][] = [[0, 0], [0, 1], [1, 0], [1, 1]];
const icons = [
  "M-30 -8L0 -24L31 -8L0 9Z M-14 -9L0 -16M-6 -5L8 -12M2 -1L16 -8",
  "M-11 -46H11L8 -22L26 1Q27 14 0 14Q-27 14 -26 1L-8 -22Z M-17 -10H17 M-13 -45H13",
  "M-29 7V-13H-17V7Z M-6 7V-26H6V7Z M17 7V-40H29V7Z",
  "M-32 -29Q-32 -36 -24 -36H24Q32 -36 32 -29V-6Q32 1 24 1H2L-13 13V1H-24Q-32 1 -32 -6Z M-19 -22H18M-19 -13H6",
];
/** Isometric projection from the spec: x = 200 + 92(i − j), y = 84 + 53(i + j). */
const project = (i: number, j: number) => [200 + 92 * (i - j), 84 + 53 * (i + j)];

const WIDE = "(min-width: 601px)";
let unfolded = false;   // the phone visitor's choice, remembered while they move between stations

/**
 * The four-station desk. It mirrors the tab row: the tabs carry keyboard focus, so the tiles are pointer
 * targets only and stay out of the tab order to avoid duplicate stops.
 */
export default function Desk({ active, code, onSelect }: {
  active: Station;
  code: string;
  onSelect: (station: Station) => void;
}) {
  // Below 600 px the desk starts folded so the content is on screen first; wider screens always show it.
  // It only renders in the browser, after the challenge has loaded, so it can look at the screen before the first paint.
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  const [open, setOpen] = useState(unfolded);
  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return (
    <details className="desk" open={wide || open}
      onToggle={(e) => { if (!wide) { unfolded = e.currentTarget.open; setOpen(unfolded); } }}>
      <summary>Workbench map</summary>
      <svg viewBox="0 0 400 325" stroke="#292c28" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <defs>
          <pattern id="desk-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(29)">
            <path d="M0 0V5" stroke="#222723" strokeWidth="1.7" />
          </pattern>
        </defs>
        <rect x="-10" y="-10" width="420" height="345" fill="none" stroke="none" />
        {stations.map((station, n) => {
          const [x, y] = project(...grid[n]);   // drawn back to front: i + j increases with n
          const selected = station === active;
          return (
            <g key={station} className="tile" data-station={station} onClick={() => onSelect(station)}>
              <g transform={`translate(${x} ${y})`}>
                <path fill="url(#desk-hatch)" d="M-86 0L0 46L86 0V15L0 61L-86 15Z" />
                <path fill={selected ? "#ccdafa" : "#fffdf4"} strokeWidth={selected ? 3 : 2} d="M-86 0L0 -46L86 0L0 46Z" />
                <path fill="#faf8ee" d={icons[n]} />
                <text y="28" textAnchor="middle">{label[station]}</text>
              </g>
            </g>
          );
        })}
        <text x="200" y="293" textAnchor="middle">WORKBENCH / {code}</text>
      </svg>
    </details>
  );
}
