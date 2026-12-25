"use client";
import { useEffect, useState } from "react";
import { api, message, type ChallengeDetail, type Job, type Quote } from "../../lib/api";
import { useGate } from "../../lib/auth";

const over = (job: Job) => ["done", "failed", "cancelled"].includes(job.state);

/** A simulation on the lab's server: say what it can cost, start it on a second press, then wait for the answer. */
export default function ServerRun({ item, params, onSaved }: {
  item: ChallengeDetail; params: Record<string, number>; onSaved: (run: string) => void;
}) {
  const model = item.model!;
  const gate = useGate();
  const [quote, setQuote] = useState<(Quote & { params: object }) | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = job && !over(job);

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setQuote(null);
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const ask = () => attempt(async () => {
    const q = await api<Quote>(`/challenges/${item.id}/quotes`, "POST", { params, mode: model.modes[0] });
    if (q.cached_run) onSaved(q.cached_run);
    else setQuote({ ...q, params });
  });
  const start = () => attempt(async () => setJob(await api<Job>(`/quotes/${quote!.id}/start`, "POST")));
  const stop = () => attempt(async () => setJob(await api<Job>(`/jobs/${job!.id}/cancel`, "POST")));

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      api<Job>(`/jobs/${job.id}`).then((next) => {
        if (next.state === "done") return onSaved(next.run!);
        setJob(next);
        if (over(next)) {
          setQuote(null);
          setError(next.error || "Run stopped.");
        }
      }).catch(() => setJob({ ...job }));   // a lost connection: look again
    }, 2000);
    return () => clearTimeout(timer);
  }, [job, running, onSaved]);

  if (!model.available) return <p className="muted">Simulations are switched off on this site. You can still record a physical test.</p>;
  return (
    <>
      <p className="muted">Want it on the board? The lab runs it again on its own computers, with {model.engines}, and keeps it only if both agree. It ranks with simulations, never with real tests.</p>
      <p role="alert">{error}</p>
      {running ? (
        <div className="row" role="status">
          <b>{job.state === "queued" ? "Waiting for a free slot…" : "Simulating…"}</b>
          <button type="button" className="mini" disabled={busy} onClick={stop}>Stop</button>
        </div>
      ) : quote?.params === params ? (   // moving a slider asks again; it never loses a run in progress
        <>
          <p>
            Free for you. It costs the lab at most ${(quote.cap / 1e9).toFixed(4)}, takes up to {Math.round(quote.max_seconds / 60)} minutes
            and uses {quote.runs_left === 1 ? "your last run" : `one of your ${quote.runs_left} runs left`} today.
          </p>
          <button type="button" className="orange" disabled={busy} onClick={start}>Start simulation →</button>
        </>
      ) : (
        <button type="button" className="orange" disabled={busy} onClick={() => gate(ask)}>{busy ? "Checking…" : "Get an official result →"}</button>
      )}
    </>
  );
}
