"use client";
import { useEffect, useState } from "react";

export const ANGLES = [0, 18, 35];

/**
 * The splashback figure from the prototype. It is an illustration: the spray is drawn from the angle,
 * not calculated, and is labelled that way wherever it appears next to measurements.
 */
export default function TapFigure({ angle, onAngle, caption = "Fig. 01 / Splashback" }: {
  angle: number;
  onAngle?: (angle: number) => void;
  caption?: string;
}) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    setPaused(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  const drops = Array.from({ length: 16 }, (_, i) => {
    const x = 284 + (i % 2 ? 1 : -1) * (45 + i * 7);
    const y = 155 + ((i * 37) % 124);
    return { i, x, y };
  });
  return (
    <div className="figure">
      <small>{caption}</small>
      <svg viewBox="0 0 560 395" stroke="#152d42" strokeWidth="2.4" fill="none" strokeLinejoin="round" role="img"
        aria-label={`Illustration of water from a tap hitting a spoon tilted ${angle} degrees and spraying outward`}>
        <defs>
          <linearGradient id="metal" x2="0" y2="1">
            <stop stopColor="#fff" /><stop offset=".25" stopColor="#bdd1df" /><stop offset=".32" stopColor="white" />
            <stop offset=".7" stopColor="#93afc4" /><stop offset="1" stopColor="#e9f5ff" />
          </linearGradient>
        </defs>
        <path fill="url(#metal)" d="M560 35H339Q253 35 253 118H313Q313 91 341 91H560" />
        <path d="M560 46H338Q271 46 269 115" stroke="white" strokeWidth="6" />
        <rect x="249" y="111" width="68" height="25" rx="5" fill="url(#metal)" />
        <path fill="#66c6ff" stroke="#117bd2" d="M265 136L271 270H296L301 136Z" />
        <path d="M275 139L279 261M290 139L288 262" stroke="white" strokeWidth="4" />
        <g transform={`rotate(-${angle} 283 277)`} style={{ transition: "0.35s" }}>
          <path fill="url(#metal)" d="M185 251Q194 315 310 303C365 299 358 267 399 265L526 272Q555 261 527 247L396 253Q362 252 340 240Q237 203 185 251Z" />
          <ellipse cx="266" cy="252" rx="81" ry="24" fill="url(#metal)" />
          <path d="M201 249Q262 216 330 250" />
        </g>
        <g stroke="#0879db" strokeLinecap="round" fill="#47bcff">
          {drops.map(({ i, x, y }) => (
            <g key={i}>
              <path fill="none" strokeWidth={(i % 3) + 1} strokeDasharray="46 12 6 20"
                d={`M284 265 Q${(x + 284) / 2} ${y - 42 + angle} ${x} ${y}`} />
              <circle cx={x} cy={y} r={2 + (i % 4)}>
                {!paused && (
                  <animate attributeName="cy" values={`${y};${y + 9};${y}`} dur={`${1 + i / 10}s`} repeatCount="indefinite" />
                )}
              </circle>
            </g>
          ))}
        </g>
        <path d="M233 136H142M233 270H142M156 136V270" strokeDasharray="5 5" strokeWidth="1.3" />
        <path d="M150 145L156 136L162 145M150 261L156 270L162 261" />
        <text x="60" y="209" fill="#162d42" stroke="none" fontFamily="monospace">height</text>
        <path d="M280 306H420M280 306L413 263" strokeDasharray="4 5" strokeWidth="1.3" />
        <text x="425" y="299" stroke="none" fill="#162d42" fontFamily="monospace">{angle}°</text>
      </svg>
      <div className="controls">
        <button type="button" onClick={() => setPaused(!paused)} aria-pressed={paused}>
          {paused ? "▶ Play" : "❚❚ Pause"}
        </button>
        {onAngle && (
          <button type="button" onClick={() => onAngle(ANGLES[(ANGLES.indexOf(angle) + 1) % ANGLES.length])}>
            ↻ Change angle
          </button>
        )}
      </div>
    </div>
  );
}
