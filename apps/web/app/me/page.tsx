"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, useRef } from "react";
import { Line, statusLabel } from "../../components/Board";
import Removals from "./Removals";
import RunLine from "../../components/RunLine";
import { api, message, when, type Challenge, type Note, type Run, type User } from "../../lib/api";
import { useAuth } from "../../lib/auth";

type Lab = { briefs: Challenge[]; saved: Challenge[]; following: Challenge[]; voted: Challenge[]; runs: Run[]; invited: number };

export default function MyLab() {
  const router = useRouter();
  const { user, ready, setUser } = useAuth();
  const [lab, setLab] = useState<Lab | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [mailed, setMailed] = useState("");
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (ready && !user) router.replace("/login?next=/me");
    if (!user || loadedFor.current === user.id) return;
    loadedFor.current = user.id;   // load once per account: a second load would show everything as already read
    Promise.all([api<Lab>("/me/lab"), api<{ items: Note[] }>("/me/inbox")])
      .then(([l, inbox]) => {
        setLab(l);
        setNotes(inbox.items);
        if (inbox.items.some((n) => !n.read)) api("/me/inbox/read", "POST").catch(() => {});   // best effort
      })
      .catch((e) => setError(message(e)));
  }, [ready, user, router]);

  function resend() {
    api("/auth/verify/resend", "POST")
      .then(() => setMailed("Sent. Check your inbox."))
      .catch((e) => setMailed(message(e)));
  }

  async function saveBio(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      setUser(await api("/auth/me", "PATCH", { bio: new FormData(e.currentTarget).get("bio") }));
      setSaved("Saved.");
    } catch (e) {
      setError(message(e));
    }
  }
  async function signOut() {
    // The cookie is cleared either way. With an identity provider, its own session has to end too.
    const { next } = await api<{ next: string }>("/auth/logout", "POST").catch(() => ({ next: "" }));
    window.location.assign(next || "/");   // a full load, so no signed-in state lingers in memory
  }
  if (!user) return <p className="page muted">Checking your account…</p>;
  const list = (title: string, items: Challenge[], empty: string) => (
    <section style={{ marginTop: 28 }}>
      <h3>{title}</h3>
      {items.length ? items.map((c) => <Line key={c.id} item={c} />) : <p>{empty}</p>}
    </section>
  );
  return (
    <div className="page">
      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <small>Private to you</small>
          <div className="row">
            <Link href={`/u/${user.handle}`} className="btn">Public profile ↗</Link>
            <button type="button" onClick={signOut}>Sign out</button>
          </div>
        </div>
        <h2 style={{ margin: "12px 0 6px" }}>My notebook</h2>
        <p>
          @{user.handle}{user.role !== "member" && <> · <span className="tag">{user.role}</span></>}
          {lab && lab.invited > 0 && <> · {lab.invited} {lab.invited === 1 ? "maker" : "makers"} joined from your links</>}
        </p>
        {!user.verified && (
          <div className="callout warm">
            <b>Confirm your email.</b>{" "}
            {user.must_verify ? "You need to confirm it before you can post results, briefs or comments." : "It lets you reset your password if you ever lose it."}
            {" "}We sent you a link when you signed up.
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="mini" onClick={resend}>Send the link again</button>
              <span role="status" className="muted">{mailed}</span>
            </div>
          </div>
        )}
        <p role="alert">{error}</p>

        <section>
          <h3>Updates</h3>
          {notes.length ? notes.map((n) => (
            <div key={n.id} className="line">
              <Link href={n.link}>{!n.read && <em>● </em>}{n.text}</Link>
              <small>{when(n.created)}</small>
            </div>
          )) : <p>Follow a challenge to hear about replies, new results and repeats.</p>}
        </section>

        <Removals />

        <section style={{ marginTop: 28 }}>
          <h3>My briefs</h3>
          {lab?.briefs.length ? lab.briefs.map((c) => (
            <div key={c.id} className="line">
              <Link href={c.status === "draft" ? `/submit?draft=${c.id}` : `/c/${c.id}`}>{c.title}</Link>
              {c.review_note && c.status === "draft" && <span className="muted">Changes requested</span>}
              <span className={`tag ${c.status}`}>{statusLabel[c.status]}</span>
            </div>
          )) : <p>Nothing yet. <Link href="/submit">Create experiment</Link> that annoys you.</p>}
        </section>

        <section style={{ marginTop: 28 }}>
          <h3>My results</h3>
          {lab?.runs.length ? lab.runs.map((r) => <RunLine key={r.id} run={r} />) : <p>Your measured runs and repeats will appear here.</p>}
        </section>

        {list("Following", lab?.following ?? [], "Challenges you follow send updates here.")}
        {list("Saved", lab?.saved ?? [], "Saved challenges are a private bookmark list.")}
        {list("Upvoted", lab?.voted ?? [], "Upvote problems you want the lab to work on.")}

        <form onSubmit={saveBio} style={{ marginTop: 28 }}>
          <label>
            Public bio
            <textarea name="bio" maxLength={280} defaultValue={user.bio} placeholder="What do you like to build or measure?" />
          </label>
          <div className="row"><button>Save bio</button><span role="status" className="muted">{saved}</span></div>
        </form>
        <label className="check" style={{ marginTop: 18 }}>
          <input type="checkbox" checked={user.email_updates} onChange={(e) => {
            setUser({ ...user, email_updates: e.target.checked });   // at once; put back if the save fails
            api<User>("/auth/me", "PATCH", { email_updates: e.target.checked })
              .catch((x) => { setUser(user); setError(message(x)); });
          }} />
          Email me updates I have not seen yet{!user.verified && " (once my email is confirmed)"}
        </label>
      </div>
    </div>
  );
}
