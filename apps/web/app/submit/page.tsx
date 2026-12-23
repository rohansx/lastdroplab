"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { groups } from "../../components/Art";
import { api, message, type ChallengeDetail } from "../../lib/api";
import { useAuth } from "../../lib/auth";

type Similar = { id: string; title: string; category: string };
type Fields = { title: string; category: string; brief: string; metric: string; method: string; help_wanted: boolean };
const empty: Fields = { title: "", category: "Kitchen", brief: "", metric: "", method: "", help_wanted: false };

export default function Submit() {
  const router = useRouter();
  const draftId = useSearchParams().get("draft");
  const { user, ready } = useAuth();
  const [id, setId] = useState(draftId);
  const [fields, setFields] = useState<Fields>(empty);
  const [note, setNote] = useState("");
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [status, setStatus] = useState({ error: "", saved: "", busy: false });
  const set = (change: Partial<Fields>) => setFields((f) => ({ ...f, ...change }));

  useEffect(() => {
    if (ready && !user) router.replace("/login?next=" + encodeURIComponent("/submit" + (draftId ? `?draft=${draftId}` : "")));
  }, [ready, user, router, draftId]);
  // "Submit a problem" from an open draft is a fresh form, never an edit of that draft.
  useEffect(() => {
    setId(draftId);
    if (!draftId) { setFields(empty); setNote(""); }
  }, [draftId]);
  useEffect(() => {
    if (!draftId || !user) return;
    api<ChallengeDetail>(`/challenges/${draftId}`)
      .then((c) => { setFields({ ...empty, ...c }); setNote(c.review_note); })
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
  if (!user) return <p className="page muted">Checking your account…</p>;
  return (
    <div className="page">
      <form className="panel narrow" onSubmit={save}>
        <small>{id ? "Your draft" : "New challenge"}</small>
        <h2 style={{ margin: "12px 0 18px" }}>Submit a problem</h2>
        <p>Describe an everyday annoyance. An editor checks it for duplicates, safety and a fair measurement, then publishes it.</p>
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
