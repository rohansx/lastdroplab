"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Board from "../components/Board";
import TapFigure from "../components/TapFigure";
import { api } from "../lib/api";

type Stats = { challenges: number; testing: number; replicated: number; runs: number; makers: number };

export default function Home() {
  const [angle, setAngle] = useState(18);
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    api<Stats>("/stats").then(setStats).catch(() => setStats(null));   // decorative: the page works without it
  }, []);
  return (
    <>
      <div className="hero">
        <div>
          <small><em>●</em> &nbsp; Experiment 001 · In the lab</small>
          <h1>Small problems.<br /><em>Big experiments.</em></h1>
          <p className="lede">
            Why does a spoon under the tap soak your shirt? Pick a problem, try a fix and measure the difference.
            Then see if someone else can repeat it.
          </p>
          <div className="row">
            <Link href="/c/1" className="btn orange">Open workbench &nbsp; ↗</Link>
            <Link href="/#board" className="btn plain">Explore challenges ↓</Link>
          </div>
        </div>
        <TapFigure angle={angle} onAngle={setAngle} />
      </div>
      {stats && stats.runs > 0 && (
        <div className="stats" aria-label="Lab numbers">
          <div className="north">
            <b>{stats.replicated}</b>
            <small>Independently repeated</small>
          </div>
          <div>
            <b>{stats.testing}</b>
            <small><Link href="/?sort=replication#board">Waiting for a repeat →</Link></small>
          </div>
          <div><b>{stats.runs}</b><small>Results on record</small></div>
          <div><b>{stats.challenges}</b><small>Open challenges</small></div>
        </div>
      )}
      <Board />
    </>
  );
}
