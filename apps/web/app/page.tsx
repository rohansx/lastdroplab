"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Board, { Card } from "../components/Board";
import SketchFigure from "../features/sketch/SketchFigure";
import { scene } from "../features/sketch/scene";
import { api, gain, when, type Challenge } from "../lib/api";

type Win = {
  id: string; challenge: string; challenge_title: string; performer: string; improvement: number;
  percent: number | null; unit: string; direction: "lower" | "higher"; repeat_of: string | null; agrees: boolean | null; created: string;
};
type Finding = {
  challenge: string; title: string; design: string | null; performer: string; improvement: number;
  percent: number | null; unit: string; direction: "lower" | "higher"; repeated_by: string[];
};
const DART = scene("paper-dart", 70);
// Models that run in the browser, so a first-time visitor can play before signing in.
const PLAY = [
  { id: "5", title: "Shape a splash-free bowl", hook: "Make three streams of water land gently. A flat tray fails all three." },
  { id: "71", title: "Stop a chair wobbling", hook: "No folded paper under the leg. Just turn it." },
  { id: "80", title: "Keep chai hot for longer", hook: "Thick mug or thin? The answer flips if you warm it first." },
];
type Stats = { challenges: number; testing: number; replicated: number; runs: number; makers: number };

export default function Home() {
  const [angle, setAngle] = useState(18);
  const [stats, setStats] = useState<Stats | null>(null);
  const [wins, setWins] = useState<Win[]>([]);
  const [waiting, setWaiting] = useState<Challenge[]>([]);
  const [found, setFound] = useState<Finding[]>([]);
  useEffect(() => {
    api<Stats>("/stats").then(setStats).catch(() => setStats(null));   // decorative: the page works without it
    api<Win[]>("/activity").then(setWins).catch(() => setWins([]));
    api<Finding[]>("/findings").then(setFound).catch(() => setFound([]));
    api<{ items: Challenge[] }>("/challenges?status=testing&sort=replication&size=3")
      .then((page) => setWaiting(page.items)).catch(() => setWaiting([]));
  }, []);
  return (
    <>
      <div className="hero">
        <div>
          <small className="blue">Field experiment &nbsp;/&nbsp; 070 &nbsp;—&nbsp; Flight</small>
          <h1>How far can<br />one sheet <em>fly?</em></h1>
          <p className="lede">
            One A4 sheet. No glue. Fold a paper plane, test its range and see if someone else can beat your design.
          </p>
          <div className="row">
            <Link href="/c/70/test" className="btn orange">Open workbench &nbsp; ↗</Link>
            <Link href="/#board" className="btn plain">All challenges ↓</Link>
          </div>
        </div>
        <figure className="figure">
          <SketchFigure scene={DART} size="full" params={{ launchDeg: angle }} caption="FIG. 70a / DART" />
          <figcaption className="controls">
            <label htmlFor="pitch">Pitch <b>{angle}°</b></label>
            <input id="pitch" type="range" min={0} max={35} value={angle} onChange={(e) => setAngle(Number(e.target.value))} />
            <button type="button" onClick={() => setAngle(18)}>Reset ↺</button>
            <small>Sketch only</small>
          </figcaption>
        </figure>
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
      <section aria-label="Play now" style={{ marginBottom: 34 }}>
        <h3 style={{ margin: "0 0 4px" }}>Play with one now</h3>
        <p className="muted" style={{ marginTop: 0 }}>Drag a slider and watch. No sign-up needed. These are computed models, not real tests.</p>
        <div className="grid">
          {PLAY.map((p) => (
            <Link key={p.id} href={`/c/${p.id}/test#model`} className="card invite" style={{ justifyContent: "flex-start" }}>
              <b>{p.title}</b>
              <span>{p.hook}</span>
              <span className="btn">Try it →</span>
            </Link>
          ))}
        </div>
      </section>
      {found.length > 0 && (
        <section aria-label="Confirmed findings" style={{ marginBottom: 34 }}>
          <h3 style={{ margin: "0 0 4px" }}>Confirmed by the lab</h3>
          <p className="muted" style={{ marginTop: 0 }}>Measured by one maker, rebuilt and measured again by another.</p>
          {found.map((f) => (
            <div key={f.challenge} className="callout" style={{ marginBottom: 10 }}>
              <b>{f.title}:</b> {f.design ?? "a quick comparison"}, {gain(f).text}{gain(f).percent && ` (${gain(f).percent})`}.{" "}
              Measured by <Link href={`/u/${f.performer}`}>@{f.performer}</Link>, repeated by{" "}
              {f.repeated_by.map((h, i) => <span key={h}>{i > 0 && ", "}<Link href={`/u/${h}`}>@{h}</Link></span>)}.{" "}
              <Link href={`/c/${f.challenge}/results`}>Read the case study →</Link>
            </div>
          ))}
        </section>
      )}
      {waiting.length > 0 && (
        <section aria-label="Needs a repeat" style={{ marginBottom: 34 }}>
          <h3 style={{ margin: "0 0 4px" }}>One repeat from confirmed</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Someone measured a fix. Nobody has checked it yet. Rebuild it, run the same test and settle it.
          </p>
          <div className="grid">
            {waiting.map((c) => {
              const claim = wins.find((w) => w.challenge === c.id && !w.repeat_of);   // the unchecked result, if recent
              return (
                <Card key={c.id} item={c} note={claim && (
                  <><Link href={`/u/${claim.performer}`}>@{claim.performer}</Link> says {gain(claim).percent ? `${gain(claim).percent} better` : gain(claim).text}. Nobody has checked. <Link href={`/c/${c.id}`}>Prove it →</Link></>
                )} />
              );
            })}
            {waiting.length < 3 && (
              <Link href="/#board" className="card invite">
                <b>Start the next one</b>
                <span>{stats ? stats.challenges - stats.testing - stats.replicated : "Dozens of"} problems have no result yet. The first accepted one goes straight to #1.</span>
                <span className="btn">Pick a problem ↓</span>
              </Link>
            )}
          </div>
        </section>
      )}
      {wins.length > 0 && (
        <section aria-label="Latest results" style={{ marginBottom: 34 }}>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
            <h3 style={{ margin: 0 }}>Fresh from the lab</h3>
            <Link href="/?sort=replication#board" className="btn">Repeat a result, earn 3× credit →</Link>
          </div>
          {wins.map((w) => {
            const g = gain(w);
            return (
              <div key={w.id} className="line">
                <Link href={`/c/${w.challenge}/results?run=${w.id}`}>{w.challenge_title}</Link>
                <span><b>{g.text}</b>{g.percent && ` · ${g.percent}`}</span>
                {w.repeat_of && <span className={`tag ${w.agrees ? "accepted" : "conflict"}`}>{w.agrees ? "Repeat agrees" : "Repeat disagrees"}</span>}
                <small><Link href={`/u/${w.performer}`}>@{w.performer}</Link> · {when(w.created)}</small>
              </div>
            );
          })}
        </section>
      )}
      <Board />
    </>
  );
}
