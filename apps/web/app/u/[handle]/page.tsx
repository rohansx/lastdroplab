"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { Line } from "../../../components/Board";
import RunLine from "../../../components/RunLine";
import { api, message, when, type Challenge, type Run } from "../../../lib/api";
import { Share } from "../../../features/workbench/Share";

type Profile = {
  handle: string; role: string; bio: string; joined: string; briefs: Challenge[]; runs: Run[];
  designs: { id: string; title: string; challenge: string; approach: string }[]; results: number; repeats: number;
};

export default function ProfilePage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = use(params);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Profile>(`/users/${encodeURIComponent(handle)}`).then(setProfile).catch((e) => setError(message(e)));
  }, [handle]);
  if (error) return <div className="page"><div className="panel narrow"><h2>Maker not found</h2><p role="alert">{error}</p></div></div>;
  if (!profile) return <p className="page muted">Loading profile…</p>;
  return (
    <div className="page">
      <div className="panel">
        <small>Maker · joined {when(profile.joined)}</small>
        <h2 style={{ margin: "12px 0 6px" }}>@{profile.handle}</h2>
        {profile.role !== "member" && <span className="tag">{profile.role}</span>}
        {profile.bio && <p>{profile.bio}</p>}
        <div className="stats" style={{ marginTop: 18 }}>
          <div className="north"><b>{profile.repeats}</b><small>Independent repeats</small></div>
          <div><b>{profile.results}</b><small>Accepted results</small></div>
          <div><b>{profile.designs.length}</b><small>Designs</small></div>
          <div><b>{profile.briefs.length}</b><small>Briefs published</small></div>
        </div>
        <Share path={`/u/${profile.handle}`} text={`@${profile.handle}'s experiments on Last Drop Lab`} />
        <section style={{ marginTop: 28 }}>
          <h3>Results</h3>
          {profile.runs.length ? profile.runs.map((r) => <RunLine key={r.id} run={r} />) : <p>No accepted results yet.</p>}
        </section>
        <section style={{ marginTop: 28 }}>
          <h3>Designs</h3>
          {profile.designs.length ? profile.designs.map((d) => (
            <div key={d.id} className="line"><Link href={`/c/${d.challenge}/results`}>{d.title}</Link><span className="tag">{d.approach}</span></div>
          )) : <p>No designs yet.</p>}
        </section>
        <section style={{ marginTop: 28 }}>
          <h3>Briefs</h3>
          {profile.briefs.length ? profile.briefs.map((c) => <Line key={c.id} item={c} />) : <p>No published briefs yet.</p>}
        </section>
      </div>
    </div>
  );
}
