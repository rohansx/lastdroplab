"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Board, { Card } from "../../components/Board";
import SketchFigure from "../sketch/SketchFigure";
import { scene } from "../sketch/scene";
import { api, gain, when, type Challenge, type ChallengeDetail, type Run } from "../../lib/api";
import ChaiHero from "./ChaiHero";

type Win = {
  id: string; challenge: string; challenge_title: string; performer: string; improvement: number;
  percent: number | null; unit: string; direction: "lower" | "higher"; kind: Run["kind"]; repeat_of: string | null; agrees: boolean | null; created: string;
};
type Finding = {
  challenge: string; title: string; design: string | null; performer: string; improvement: number;
  percent: number | null; unit: string; direction: "lower" | "higher"; repeated_by: string[];
};
// The equipment and method come from each challenge; the number of tries is the least that can be ranked.
const AT_HOME = [
  { id: "70", scene: scene("paper-dart", 70), tries: "10 throws", title: "How far can one sheet fly?", text: "You need A4 paper, a tape measure and a clear room. Take turns throwing a plain dart and your own fold." },
  { id: "26", scene: scene("chai-biscuit", 26), tries: "6 rounds of 10 dips", title: "Can a biscuit survive the dip?", text: "You need biscuits and warm tea. Dip for three seconds, lift at different angles and count the breaks." },
  { id: "1", scene: scene("spoon-splash", 1), tries: "6 tries", title: "How do you rinse a spoon without a shower?", text: "You need a spoon, dry towels and a kitchen scale. Tilt the spoon, then weigh what the towels caught." },
];
// Models anyone can play before signing in: the question, what you change and what it changes.
const PLAY = [
  { id: "10", title: "What shape of toilet doesn’t splash back?", hook: "Widen the bowl. Watch the water jump." },
  { id: "80", title: "Does a wider cup cool faster?", hook: "Change the cup. Watch the minutes above 60 °C." },
  { id: "71", title: "Can you stop the wobble without folding a napkin?", hook: "Turn the chair. Less lift is better." },
  { id: "5", title: "Can you make three streams land at a gentler angle?", hook: "Bend the bowl. Watch the landing angle. Splash still needs a towel test." },
  { id: "14", title: "Which speed bump throws you up the least?", hook: "Stretch the bump. Watch a wheel fly off it in 3D." },
  { id: "50", title: "How do you stop a bottle rolling away?", hook: "Tape coins to its base. Find the point where it stays." },
  { id: "17", title: "How do you stop one shampoo bottle knocking over the rest?", hook: "Move them closer, or further apart. The middle is the trap." },
  { id: "57", title: "How do you stop the water surging when a tanker brakes?", hook: "Add walls inside. Watch the water calm down." },
];
type Stats = { challenges: number; testing: number; replicated: number; runs: number; makers: number };

export default function Home({ hero, heroId }: { hero: ChallengeDetail | null; heroId: string }) {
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
  // While every result is a simulation, the next useful thing anyone can do is measure one.
  const unproven = wins.length > 0 && wins.every((w) => w.kind === "simulation") ? wins[0] : null;
  return (
    <>
      <div className="hero ask">
        <div>
          <h1>Can a cold mug steal your <em>chai’s heat?</em></h1>
          <p className="lede">One cup. Same tea. How long can you keep it above 60 °C?</p>
        </div>
        <ChaiHero item={hero} id={heroId} />
      </div>
      <section aria-label="Play now" style={{ marginBottom: 34 }}>
        <h3 style={{ margin: "0 0 4px" }}>Play now</h3>
        <p className="muted" style={{ marginTop: 0 }}>No sign-up needed. These are computed models, not real tests.</p>
        <div className="grid four">
          {PLAY.map((p) => (
            <Link key={p.id} href={`/c/${p.id}/test#model`} className="card invite" style={{ justifyContent: "flex-start" }}>
              <b>{p.title}</b>
              <span>{p.hook}</span>
              <span className="btn">Play →</span>
            </Link>
          ))}
        </div>
      </section>
      {unproven && (
        <section aria-label="Can you repeat this?" style={{ marginBottom: 34 }}>
          <h3 style={{ margin: "0 0 4px" }}>Nobody has tried this for real</h3>
          <div className="callout warm">
            <b>{unproven.challenge_title}:</b> {gain(unproven).text}{gain(unproven).percent && ` (${gain(unproven).percent})`}{" "}
            <span className="tag">Simulated</span> by <Link href={`/u/${unproven.performer}`}>@{unproven.performer}</Link>.{" "}
            <Link href={`/c/${unproven.challenge}/results?run=${unproven.id}`}>See their settings</Link>, then{" "}
            <Link href={`/c/${unproven.challenge}/test#real-test`}>be the first to measure it →</Link>
          </div>
        </section>
      )}
      <section aria-label="Try at home" style={{ marginBottom: 34 }}>
        <h3 style={{ margin: "0 0 4px" }}>Try at home</h3>
        <div className="grid">
          {AT_HOME.map((t) => (
            <Link key={t.id} href={`/c/${t.id}/test`} className="card" style={{ textDecoration: "none" }}>
              <small>Try at home · {t.tries}</small>
              <div className="art"><SketchFigure scene={t.scene} caption={`fig. ${t.id.padStart(3, "0")}`} /></div>
              <section><b>{t.title}</b><p className="muted">{t.text}</p></section>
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
                <span><b>{g.text}</b>{g.percent && ` · ${g.percent}`} {w.kind === "simulation" && <span className="tag">Simulated</span>}</span>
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
