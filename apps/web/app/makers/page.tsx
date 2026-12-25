"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, message } from "../../lib/api";
import { useAuth } from "../../lib/auth";

type Stats = { challenges: number; testing: number; replicated: number; runs: number };
type Maker = { handle: string; role: string; results: number; repeats: number; score: number };

/** What the signed-in maker needs to do to move up one place. Credit is the only thing that moves it. */
function nudge(makers: Maker[], handle: string): string {
  const at = makers.findIndex((m) => m.handle === handle);
  if (at < 0) {
    return makers.length >= 25   // the list is the top 25, so absence does not mean no credit
      ? "You are not in the top 25 yet. Independent repeats are the fastest way up."
      : "You have no credit yet. One accepted result puts you on this list.";
  }
  if (at === 0) {
    return makers[1] ? `You lead the lab, ${makers[0].score - makers[1].score} ahead of @${makers[1].handle}.` : "You lead the lab.";
  }
  const repeats = Math.ceil((makers[at - 1].score - makers[at].score + 1) / 3);
  return `You are #${at + 1}. ${repeats} independent ${repeats === 1 ? "repeat" : "repeats"} would take you past @${makers[at - 1].handle}.`;
}

export default function Makers() {
  const [makers, setMakers] = useState<Maker[] | null>(null);
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const { user } = useAuth();
  useEffect(() => {
    api<Stats>("/stats").then(setStats).catch(() => setStats(null));   // decorative: the page works without it
    api<Maker[]>("/leaderboard").then(setMakers).catch((e) => setError(message(e)));
  }, []);
  return (
    <div className="page">
      <div className="panel">
        <small>Reputation</small>
        <h2 style={{ margin: "12px 0 6px" }}>Makers</h2>
        <p>
          Credit comes from accepted work. A result earns 1 point. Independently repeating someone else’s test earns 3,
          whether it agrees or not. Votes and popularity earn nothing.
        </p>
        {stats && (
          <div className="stats" aria-label="Lab numbers">
            <div className="north"><b>{stats.replicated}</b><small>Independently repeated</small></div>
            <div><b>{stats.testing}</b><small><Link href="/?sort=replication#board">Waiting for a repeat →</Link></small></div>
            <div><b>{stats.runs}</b><small>Results on record</small></div>
            <div><b>{stats.challenges}</b><small>Open challenges</small></div>
          </div>
        )}
        <p role="alert">{error}</p>
        {makers && !makers.length && <p>No accepted results yet. The first one puts you at the top.</p>}
        {makers && makers.length > 0 && (
          <table>
            <thead><tr><th>#</th><th>Maker</th><th>Results</th><th>Repeats</th><th>Credit</th></tr></thead>
            <tbody>
              {makers.map((m, i) => (
                <tr key={m.handle} className={m.handle === user?.handle ? "me" : undefined}>
                  <td>{i + 1}</td>
                  <td><Link href={`/u/${m.handle}`}>@{m.handle}</Link></td>
                  <td>{m.results}</td><td>{m.repeats}</td><td><b>{m.score}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {makers && user && <p role="status"><b>{nudge(makers, user.handle)}</b></p>}
        <p><Link href="/?sort=replication#board" className="btn orange">Find a test to repeat →</Link></p>
      </div>
    </div>
  );
}
