"use client";
import PlanList from "../../components/PlanList";
import Link from "next/link";
import { useCallback, useEffect, useState, useRef } from "react";
import { api, fmt, gain, message, when, type Challenge, type Plan, type Run } from "../../lib/api";
import { useAuth } from "../../lib/auth";

type Report = { id: string; kind: string; target: string; reason: string; reporter_handle: string; excerpt: string; challenge: string };
type Queue = { briefs: (Challenge & { plan: Plan | null; similar: { id: string; title: string }[] })[]; runs: Run[]; reports: Report[];
  appeals: (Report & { owner_handle: string; resolver_handle: string; resolution: string; appeal: string })[] };
type Person = { id: string; handle: string; email: string; role: string; status: string };
type Entry = { id: number; handle: string; action: string; target: string; detail: string; created: string };
type Metrics = {
  brief_opened: number; test_started: number; home_opened: number; ready: number | null; activation: number | null; replay: number | null;
  dare_opened: number; dare_edits: number | null; share_tapped: number; link_copied: number; real_test_opened: number; run_submitted: number; repeat_accepted: number; report_resolved: number;
  returning_makers: number; invited_signups: number; unresolved_reports: number; brief_to_test: number | null;
};
const part = (percent: number | null) => (percent === null ? "–" : `${percent}%`);
const tabs = ["Briefs", "Runs", "Reports", "People", "History", "Numbers"] as const;

export default function Review() {
  const { user, ready } = useAuth();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Briefs");
  const [queue, setQueue] = useState<Queue | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [log, setLog] = useState<Entry[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState("");
  const opened = useRef(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const admin = user?.role === "admin";
  const allowed = user && user.role !== "member";

  const load = useCallback(() => {
    if (!allowed) return;
    api<Queue>("/review/queue")
      .then((q) => {
        setQueue(q);
        // Open on the first queue that has work, once, so an empty Briefs tab does not hide waiting runs.
        if (!opened.current) {
          opened.current = true;
          if (!q.briefs.length) setTab(q.runs.length ? "Runs" : q.reports.length ? "Reports" : "Briefs");
        }
      })
      .catch((e) => setError(message(e)));
    api<Entry[]>("/review/audit").then(setLog).catch((e) => setError(message(e)));
    api<Metrics>("/review/metrics").then(setMetrics).catch((e) => setError(message(e)));
    if (admin) api<Person[]>("/review/users").then(setPeople).catch((e) => setError(message(e)));
  }, [allowed, admin]);
  useEffect(load, [load]);

  // Every decision goes through here: send it, then refresh the queue from the server.
  const decide = (path: string, body: Record<string, unknown>, method = "POST") => () => {
    setError("");
    api(path, method, body).then(load).catch((e) => setError(message(e)));
  };
  const note = (key: string, placeholder: string) => (
    <input aria-label={placeholder} placeholder={placeholder} value={notes[key] ?? ""} maxLength={600}
      onChange={(e) => setNotes({ ...notes, [key]: e.target.value })} />
  );

  if (!ready) return <p className="page muted">Checking your account…</p>;
  if (!allowed) {
    return (
      <div className="page"><div className="panel narrow">
        <h2>Reviewers only</h2>
        <p>This desk is for editors who publish briefs and check evidence. <Link href="/">Back to the board</Link></p>
      </div></div>
    );
  }
  const counts: Record<string, number | undefined> = {
    Briefs: queue?.briefs.length, Runs: queue?.runs.length, Reports: queue ? queue.reports.length + queue.appeals.length : undefined,
  };
  return (
    <div className="page">
      <div className="panel">
        <small>Review desk</small>
        <h2 style={{ margin: "12px 0 18px" }}>Queue</h2>
        <div className="row tabs" role="tablist" aria-label="Review queues">
          {tabs.filter((t) => t !== "People" || admin).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => { opened.current = true; setTab(t); }}>
              {t} {counts[t] ?? ""}
            </button>
          ))}
        </div>
        <p role="alert">{error}</p>

        {tab === "Briefs" && (queue?.briefs.length ? queue.briefs.map((b) => (
          <div key={b.id} className="post desk-card">
            <small>{b.category} · @{b.author_handle} · {when(b.created)}</small>
            <h3 style={{ marginTop: 8 }}><Link href={`/c/${b.id}`}>{b.title}</Link></h3>
            <p>{b.brief}</p>
            <PlanList plan={b.plan} />
            {b.help_wanted && <p className="tag pending">Author asked for help defining the measurement</p>}
            <label>Measurement, with the unit in brackets
              <input defaultValue={b.metric} maxLength={100} placeholder="Leak (g)"
                onChange={(e) => setNotes({ ...notes, [`metric-${b.id}`]: e.target.value })} />
            </label>
            <label>Test method
              <textarea defaultValue={b.method} maxLength={1200}
                onChange={(e) => setNotes({ ...notes, [`method-${b.id}`]: e.target.value })} />
            </label>
            <label>Better is
              <select className="wide" defaultValue="lower"
                onChange={(e) => setNotes({ ...notes, [`direction-${b.id}`]: e.target.value })}>
                <option value="lower">Lower (less spill, less noise)</option>
                <option value="higher">Higher (more distance, longer life)</option>
              </select>
            </label>
            <label>Score on
              <select className="wide" defaultValue="mean"
                onChange={(e) => setNotes({ ...notes, [`statistic-${b.id}`]: e.target.value })}>
                <option value="mean">The mean of all pairs</option>
                <option value="median">The median, so one odd trial counts less</option>
              </select>
            </label>
            <label>Pairs needed to be ranked
              <input type="number" min={1} max={20} defaultValue={3}
                onChange={(e) => setNotes({ ...notes, [`pairs-${b.id}`]: e.target.value })} />
            </label>
            {note(`brief-${b.id}`, "Reason, if you request changes")}
            {b.similar.length > 0 && (
              <details style={{ marginBottom: 14 }}>
                <summary className="label">Possible duplicates ({b.similar.length})</summary>
                {b.similar.map((s) => (
                  <p key={s.id} className="row">
                    <Link href={`/c/${s.id}`}>{s.title}</Link>
                    <button type="button" className="mini" aria-label={`Merge into ${s.title}`} onClick={decide(`/review/challenges/${b.id}`,
                      { action: "merge", into: s.id, note: notes[`brief-${b.id}`] ?? "" })}>Merge into this</button>
                  </p>
                ))}
              </details>
            )}
            <div className="row">
              <button type="button" className="orange" onClick={decide(`/review/challenges/${b.id}`, {
                action: "publish", metric: notes[`metric-${b.id}`] ?? b.metric, method: notes[`method-${b.id}`] ?? b.method,
                direction: notes[`direction-${b.id}`] ?? "lower", statistic: notes[`statistic-${b.id}`] ?? "mean",
                min_pairs: Number(notes[`pairs-${b.id}`] || 3) })}>
                Publish
              </button>
              <button type="button" onClick={decide(`/review/challenges/${b.id}`, { action: "request_changes", note: notes[`brief-${b.id}`] ?? "" })}>
                Request changes
              </button>
              <button type="button" className="plain" onClick={decide(`/review/challenges/${b.id}`, { action: "archive", note: notes[`brief-${b.id}`] ?? "" })}>
                Archive
              </button>
            </div>
          </div>
        )) : <p>No briefs are waiting.</p>)}

        {tab === "Runs" && (queue?.runs.length ? queue.runs.map((r) => (
          <div key={r.id} className="post desk-card">
            <small>@{r.performer} · {r.kind} · {when(r.created)}</small>
            <h3 style={{ marginTop: 8 }}><Link href={`/c/${r.challenge}/results?run=${r.id}`}>{r.challenge_title}</Link></h3>
            <p className="big">{gain(r).text}{gain(r).percent && ` · ${gain(r).percent}`}</p>
            <p>
              {r.pairs.map(([b, v]) => `${b}→${v}`).join("  ·  ")} {r.unit} · mean {fmt(r.baseline)} → {fmt(r.variant)}
              {r.pairs.length < r.min_pairs && <> · <b>fewer than {r.min_pairs} pairs, will not be ranked</b></>}
            </p>
            {r.repeat_of && (
              <p className={`tag ${r.agrees ? "accepted" : "conflict"}`}>
                Repeat · {r.agrees ? "agrees with the original" : "disagrees: accepting records a visible conflict"}
              </p>
            )}
            <p>{r.notes}</p>
            <div className="thumbs">
              {r.evidence.map((e) => (
                <a key={e.id} href={`/api/v1/assets/${e.id}`} target="_blank" rel="noopener">
                  {e.mime.startsWith("image/") ? <img src={`/api/v1/assets/${e.id}`} alt={`Evidence ${e.name}`} /> : <span className="tag">{e.mime}</span>}
                </a>
              ))}
              {!r.evidence.length && <span className="muted">No evidence attached.</span>}
            </div>
            {r.mine ? <p className="muted">This is your own run. Another reviewer has to check it.</p> : (
              <>
                {note(`run-${r.id}`, "Reason, if you do not accept it")}
                <div className="row">
                  <button type="button" className="orange" onClick={decide(`/review/runs/${r.id}`, { action: "accept" })}>Accept</button>
                  <button type="button" onClick={decide(`/review/runs/${r.id}`, { action: "reject", note: notes[`run-${r.id}`] ?? "" })}>Do not accept</button>
                </div>
              </>
            )}
          </div>
        )) : <p>No runs are waiting.</p>)}

        {tab === "Reports" && queue?.appeals.map((a) => (
          <div key={a.id} className="post desk-card">
            <small>Appeal from @{a.owner_handle} about their {a.kind}. First decided by @{a.resolver_handle}</small>
            <p>“{a.excerpt}”</p>
            <p><b>Taken down because:</b> {a.resolution}</p>
            <p><b>They say:</b> {a.appeal}</p>
            {note(`appeal-${a.id}`, "Answer to the maker (required)")}
            <div className="row">
              <button type="button" className="orange" onClick={decide(`/review/appeals/${a.id}`, { action: "restore", note: notes[`appeal-${a.id}`] ?? "" })}>
                Put it back
              </button>
              <button type="button" onClick={decide(`/review/appeals/${a.id}`, { action: "keep", note: notes[`appeal-${a.id}`] ?? "" })}>Keep it down</button>
            </div>
          </div>
        ))}
        {tab === "Reports" && (queue?.reports.length ? queue.reports.map((r) => (
          <div key={r.id} className="post desk-card">
            <small>{r.kind} reported by @{r.reporter_handle}</small>
            <p><b>{r.reason}</b></p>
            <p>“{r.excerpt}”</p>
            <p><Link href={`/c/${r.challenge}/${r.kind === "comment" ? `discuss?comment=${r.target}` : r.kind === "run" ? `results?run=${r.target}` : ""}`}>Open in context ↗</Link></p>
            {note(`report-${r.id}`, "Decision note (required)")}
            <div className="row">
              <button type="button" className="orange" onClick={decide(`/review/reports/${r.id}`, { action: "uphold", note: notes[`report-${r.id}`] ?? "" })}>
                Uphold and {r.kind === "comment" ? "hide" : r.kind === "run" ? "reject run" : "archive"}
              </button>
              <button type="button" onClick={decide(`/review/reports/${r.id}`, { action: "dismiss", note: notes[`report-${r.id}`] ?? "" })}>Dismiss</button>
            </div>
          </div>
        )) : <p>No open reports.</p>)}

        {tab === "People" && admin && (
          <table>
            <thead><tr><th>Maker</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/u/${p.handle}`}>@{p.handle}</Link></td>
                  <td>{p.email}</td>
                  <td>
                    <select aria-label={`Role for ${p.handle}`} value={p.role} disabled={p.id === user!.id}
                      onChange={(e) => decide(`/review/users/${p.id}`, { role: e.target.value }, "PATCH")()}>
                      {["member", "reviewer", "admin"].map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </td>
                  <td>
                    <button type="button" className="mini" disabled={p.id === user!.id}
                      onClick={decide(`/review/users/${p.id}`, { status: p.status === "active" ? "suspended" : "active" }, "PATCH")}>
                      {p.status === "active" ? "Suspend" : "Reinstate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === "History" && (log.length ? log.map((a) => (
          <div key={a.id} className="line">
            <span style={{ flex: 1 }}><b>{a.action}</b> · {a.target}{a.detail && ` · ${a.detail}`}</span>
            {a.action === "report.upheld" && a.target.startsWith("comment:") && (
              <button type="button" className="mini" title="The appeal path: put the hidden comment back"
                onClick={decide(`/review/comments/${a.target.slice(8)}/restore`, {})}>Restore comment</button>
            )}
            <small>@{a.handle}</small><small>{when(a.created)}</small>
          </div>
        )) : <p>No decisions recorded yet.</p>)}

        {tab === "Numbers" && metrics && (
          <>
            <p className="muted">Last 7 days. Events are counted once per visitor per day and hold no comment text or identity.</p>
            <div className="stats">
              <div className="north"><b>{metrics.repeat_accepted}</b><small>Independent repeats accepted</small></div>
              <div><b>{part(metrics.brief_to_test)}</b><small>Brief to test</small></div>
              <div><b>{metrics.run_submitted}</b><small>Runs submitted</small></div>
              <div><b>{metrics.unresolved_reports}</b><small>Unresolved reports</small></div>
              <div><b>{metrics.brief_opened}</b><small>Briefs opened</small></div>
              <div><b>{metrics.test_started}</b><small>Tests started</small></div>
              <div><b>{metrics.returning_makers}</b><small>Returning makers</small></div>
              <div><b>{metrics.report_resolved}</b><small>Reports resolved</small></div>
              <div><b>{metrics.invited_signups}</b><small>Joined from a shared link</small></div>
              <div><b>{metrics.home_opened}</b><small>Homepage visitors, per day</small></div>
              <div><b>{part(metrics.ready)}</b><small>Slider worked within 3 s</small></div>
              <div><b>{part(metrics.activation)}</b><small>Changed the score within 10 s</small></div>
              <div><b>{part(metrics.replay)}</b><small>Then tried a second setting</small></div>
              <div><b>{metrics.share_tapped}</b><small>Share taps (not proof it was sent)</small></div>
              <div><b>{metrics.link_copied}</b><small>Links copied</small></div>
              <div><b>{metrics.dare_opened}</b><small>Dares opened</small></div>
              <div><b>{part(metrics.dare_edits)}</b><small>Of those, tried to beat it</small></div>
              <div><b>{metrics.real_test_opened}</b><small>Real-test guides opened</small></div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
