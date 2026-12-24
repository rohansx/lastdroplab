"use client";
import Link from "next/link";
import { useState } from "react";
import { api, message, type Proposal } from "../../lib/api";

/** One sentence in, an editable test out. It fills the form below; nothing is saved until the person saves it. */
export default function Planner({ ai, onPlan }: { ai: boolean; onPlan: (p: Proposal, question: string) => void }) {
  const [question, setQuestion] = useState("");
  const [plan, setPlan] = useState<Proposal | null>(null);
  const [status, setStatus] = useState({ error: "", busy: false });

  async function draft() {
    if (question.trim().length < 8) return setStatus({ error: "Write a full sentence, so there is something to plan from.", busy: false });
    setStatus({ error: "", busy: true });
    try {
      const p = await api<Proposal>("/proposals", "POST", { question });
      setPlan(p);
      onPlan(p, question.trim());
      setStatus({ error: "", busy: false });
    } catch (e) {
      setStatus({ error: message(e), busy: false });
    }
  }
  return (
    <section className="callout" aria-label="Planner" style={{ marginBottom: 18 }}>
      <label>
        What do you want to find out?
        <textarea rows={2} maxLength={400} value={question} placeholder="Can a wider base stop my cup from tipping?"
          onChange={(e) => setQuestion(e.target.value)} />
      </label>
      <button type="button" disabled={status.busy} onClick={draft}>{status.busy ? "Drafting…" : "Draft a test for me"}</button>
      {ai && <p className="muted">Your question is sent to an AI service to write the draft. Leave out anything personal.</p>}
      <p role="alert">{status.error}</p>
      {plan && (
        <div role="status">
          {plan.note && <p><b>{plan.note}</b></p>}
          <p>
            {plan.metric
              ? <><b>Check these guesses.</b> The form below is filled in and nothing is saved yet.</>
              : <><b>This needs a little more from you.</b> Only the title and problem are filled in below.</>}
          </p>
          <ul>{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          {plan.similar.filter((s) => s.has_model).map((s) => (
            <p key={s.id}>There is already a tested model for something close: <Link href={`/c/${s.id}/test`}>{s.title} →</Link></p>
          ))}
          <small>{plan.source === "built-in" ? (plan.metric ? "Matched to a reviewed test" : "") : "Drafted by AI, checked against the lab’s rules"}</small>
        </div>
      )}
    </section>
  );
}
