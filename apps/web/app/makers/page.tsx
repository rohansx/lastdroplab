"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, message } from "../../lib/api";

type Maker = { handle: string; role: string; results: number; repeats: number; score: number };

export default function Makers() {
  const [makers, setMakers] = useState<Maker[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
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
        <p role="alert">{error}</p>
        {makers && !makers.length && <p>No accepted results yet. The first one puts you at the top.</p>}
        {makers && makers.length > 0 && (
          <table>
            <thead><tr><th>#</th><th>Maker</th><th>Results</th><th>Repeats</th><th>Credit</th></tr></thead>
            <tbody>
              {makers.map((m, i) => (
                <tr key={m.handle}>
                  <td>{i + 1}</td>
                  <td><Link href={`/u/${m.handle}`}>@{m.handle}</Link></td>
                  <td>{m.results}</td><td>{m.repeats}</td><td><b>{m.score}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p><Link href="/?sort=replication#board" className="btn orange">Find a test to repeat →</Link></p>
      </div>
    </div>
  );
}
