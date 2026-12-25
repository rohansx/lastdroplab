"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import SketchFigure from "../../features/sketch/SketchFigure";
import { scene as newScene, TEMPLATES, validate, type Scene } from "../../features/sketch/scene";
import { api, groups, message, planFields, type ChallengeDetail, type Plan, type Proposal, type Starter } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import Planner from "./Planner";

type Similar = { id: string; title: string; category: string };
type Fields = { title: string; category: string; brief: string; metric: string; method: string; help_wanted: boolean; scene: Scene | null; plan: Partial<Plan> | null };
const empty: Fields = { title: "", category: "Kitchen", brief: "", metric: "", method: "", help_wanted: false, scene: null, plan: null };
// Drawings a creator can pick and adjust. The other templates are fixed figures for seeded challenges.
const DRAWINGS = Object.entries(TEMPLATES).filter(([, t]) => Object.keys(t.params).length > 0);

/** What a finished one looks like and what happens to it, before anyone is asked for an account. */
function Welcome({ next }: { next: string }) {
  return (
    <div className="page">
      <div className="panel narrow">
        <small>New challenge</small>
        <h2 style={{ margin: "12px 0 18px" }}>Create experiment</h2>
        <p>Something small annoys you every day? Describe it, and other people can help you fix it.</p>
        <div className="callout">
          <span className="tag">Example</span>
          <p><b>The leaky lunchbox</b></p>
          <p><b>What goes wrong:</b> Dal leaks into my bag. Would a second seal help?</p>
          <p><b>What to measure:</b> Water that escapes, in grams.</p>
          <p><b>How to test:</b> Fill the box with 200 ml of water, shake it for 10 seconds over a dry towel and weigh the towel.</p>
        </div>
        <ol className="how">
          <li><b>You write it.</b> Rough is fine. Drafts are private.</li>
          <li><b>An editor reads it.</b> They check that it is safe, new and fair to measure, and may suggest changes.</li>
          <li><b>It goes on the board.</b> Anyone can test it, and you hear about every result.</li>
        </ol>
        <Link href={"/login?next=" + encodeURIComponent(next)} className="btn orange">Sign in to start →</Link>
      </div>
    </div>
  );
}

export default function Submit() {
  const router = useRouter();
  const draftId = useSearchParams().get("draft");
  const { user, ready } = useAuth();
  const [id, setId] = useState(draftId);
  const [fields, setFields] = useState<Fields>(empty);
  const [note, setNote] = useState("");
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [status, setStatus] = useState({ error: "", saved: "", busy: false });
  const [starters, setStarters] = useState<{ ai: boolean; items: Starter[] }>({ ai: false, items: [] });
  useEffect(() => {
    api<typeof starters>("/starters").then(setStarters).catch(() => {});   // a shortcut only: the form works without it
  }, []);
  const set = (change: Partial<Fields>) => setFields((f) => ({ ...f, ...change }));

  // "Create experiment" from an open draft is a fresh form, never an edit of that draft.
  useEffect(() => {
    setId(draftId);
    if (!draftId) { setFields(empty); setNote(""); }
  }, [draftId]);
  useEffect(() => {
    if (!draftId || !user) return;
    api<ChallengeDetail>(`/challenges/${draftId}`)
      .then((c) => { setFields({ ...empty, ...c, scene: validate(c.scene) }); setNote(c.review_note); })
      .catch((e) => setStatus((s) => ({ ...s, error: message(e) })));
  }, [draftId, user]);
  // Suggest similar challenges before posting, so duplicates turn into votes instead.
  useEffect(() => {
    if (fields.title.trim().length < 4) return setSimilar([]);
    const timer = setTimeout(() => {
      api<Similar[]>(`/challenges/similar?title=${encodeURIComponent(fields.title)}`)
        .then((rows) => setSimilar(rows.filter((r) => r.id !== id)))
        .catch(() => setSimilar([]));   // a hint only: never block the form on it
    }, 350);
    return () => clearTimeout(timer);
  }, [fields.title, id]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitting = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "submit";
    setStatus({ error: "", saved: "", busy: true });
    try {
      const body = { ...fields, help_wanted: fields.help_wanted || !fields.metric.trim() };
      const saved = await api<{ id: string }>(id ? `/challenges/${id}` : "/challenges", id ? "PATCH" : "POST", body);
      setId(saved.id);
      if (submitting) {
        await api(`/challenges/${saved.id}/submit`, "POST");
        router.push(`/c/${saved.id}`);
      } else {
        setStatus({ error: "", saved: "Draft saved. Only you can see it.", busy: false });
        router.replace(`/submit?draft=${saved.id}`, { scroll: false });
      }
    } catch (e) {
      setStatus({ error: message(e), saved: "", busy: false });
    }
  }
  function usePlan(p: Proposal, question: string) {
    setFields((f) => ({ ...f, title: f.title || p.title, category: p.category, brief: f.brief || question, metric: p.metric,
      method: p.method, plan: p.plan, scene: f.scene ?? (p.scene ? newScene(p.scene, 1 + Math.floor(Math.random() * 9999)) : null) }));
  }
  const untouched = !fields.metric && !fields.method && !Object.values(fields.plan ?? {}).some(Boolean);
  if (!ready) return <p className="page muted">Checking your account…</p>;
  if (!user) return <Welcome next={"/submit" + (draftId ? `?draft=${draftId}` : "")} />;
  return (
    <div className="page">
      <form className="panel narrow" onSubmit={save}>
        <small>{id ? "Your draft" : "New challenge"}</small>
        <h2 style={{ margin: "12px 0 18px" }}>Create experiment</h2>
        <p>Describe an everyday annoyance. An editor checks it for duplicates, safety and a fair measurement, then publishes it.</p>
        {!id && <Planner ai={starters.ai} onPlan={usePlan} />}
        {note && <div className="callout warm"><b>Reviewer asked for changes:</b> {note}</div>}
        <label>
          Title
          <input required minLength={3} maxLength={100} value={fields.title} placeholder="The leaky lunchbox"
            onChange={(e) => set({ title: e.target.value })} />
        </label>
        {similar.length > 0 && (
          <div className="callout">
            <b>Is it one of these?</b> Upvote an existing challenge instead of posting a duplicate.
            {similar.map((s) => (
              <div key={s.id}><Link href={`/c/${s.id}`} target="_blank">{s.title} ↗</Link> <span className="muted">{s.category}</span></div>
            ))}
          </div>
        )}
        <label>
          Category
          <select className="wide" value={fields.category} onChange={(e) => set({ category: e.target.value })}>
            {groups.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>
          What goes wrong?
          <textarea required maxLength={1200} value={fields.brief} placeholder="Describe the problem and, if you have one, a design change to try."
            onChange={(e) => set({ brief: e.target.value })} />
        </label>
        {untouched && starters.items.length > 0 && (
          <div className="callout">
            <b>Start from a fair test.</b> Pick the closest one and change anything.
            <div className="row" style={{ marginTop: 10 }}>
              {starters.items.map((s) => (
                <button key={s.key} type="button" className="mini"
                  onClick={() => set({ metric: s.metric, method: s.method, plan: s.plan,
                    scene: fields.scene ?? (s.scene ? newScene(s.scene, 1 + Math.floor(Math.random() * 9999)) : null) })}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <label>
          What should be measured? (optional)
          <input maxLength={100} value={fields.metric} placeholder="Leak (g): put the unit in brackets"
            onChange={(e) => set({ metric: e.target.value })} />
        </label>
        <p className="muted">Not sure how to measure it? Leave this empty and a reviewer will help you define it.</p>
        <label>
          How can someone repeat the test? (optional)
          <textarea maxLength={1200} value={fields.method} placeholder="Equipment, steps and what to keep fixed."
            onChange={(e) => set({ method: e.target.value })} />
        </label>
        <details style={{ marginBottom: 16 }}>
          <summary className="label">Plan details (optional)</summary>
          <p className="muted">Fill in what you know. A reviewer sees this and can help with the rest.</p>
          {planFields.map(([key, label, hint]) => (
            <label key={key}>
              {label}
              <textarea rows={2} maxLength={400} value={fields.plan?.[key] ?? ""} placeholder={hint}
                onChange={(e) => set({ plan: { ...fields.plan, [key]: e.target.value } })} />
            </label>
          ))}
        </details>
        <label>
          Drawing (optional)
          <select className="wide" value={fields.scene?.template ?? ""}
            onChange={(e) => set({ scene: e.target.value ? newScene(e.target.value, 1 + Math.floor(Math.random() * 9999)) : null })}>
            <option value="">No drawing yet</option>
            {DRAWINGS.map(([key, t]) => <option key={key} value={key}>{t.title}</option>)}
            {fields.scene && !DRAWINGS.some(([key]) => key === fields.scene!.template) && (
              <option value={fields.scene.template}>{TEMPLATES[fields.scene.template].title}</option>
            )}
          </select>
        </label>
        {fields.scene && (
          <figure className="figure" style={{ marginBottom: 16 }}>
            <SketchFigure scene={fields.scene} size="full" />
            {Object.entries(TEMPLATES[fields.scene.template].params).map(([name, r]) => (
              <figcaption key={name} className="controls">
                <label htmlFor={`scene-${name}`}>{r.label} <b>{fields.scene!.params[name]}{r.unit}</b></label>
                <input id={`scene-${name}`} type="range" min={r.min} max={r.max} value={fields.scene!.params[name]}
                  onChange={(e) => set({ scene: { ...fields.scene!, params: { ...fields.scene!.params, [name]: Number(e.target.value) } } })} />
                <small>Sketch only</small>
              </figcaption>
            ))}
          </figure>
        )}
        <p className="muted">
          A drawing shows the setup. It never predicts a result. No fitting template? Leave it empty and ask for one in your brief.
        </p>
        <p role="alert">{status.error}</p>
        <p role="status" className="muted">{status.saved}</p>
        <div className="row">
          <button className="orange" value="submit" disabled={status.busy}>Submit for review →</button>
          <button value="draft" disabled={status.busy}>Save draft</button>
        </div>
      </form>
    </div>
  );
}
