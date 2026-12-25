"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, fmt, gain, inputs, message, when, type Ranking, type Run } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import Replay from "./Replay";
import { approachLabel } from "./DesignPicker";
import { ReportButton, Share } from "./Share";
import type { PanelProps } from "./Workbench";

const kindLabel = { physical: "Physical tests", simulation: "Simulations", illustration: "Illustrations" };
const stateLabel = { pending: "Pending review", accepted: "Accepted", rejected: "Not accepted", conflict: "Conflicting repeat" };

function unrankedReason(r: Run) {
  if (r.state === "pending") return "Waiting for a reviewer.";
  if (r.state === "rejected") return r.review_note || "Not accepted.";
  if (r.state === "conflict") return "Disagrees with the run it repeats. Kept visible on purpose.";
  if (r.kind === "illustration") return "Illustrations are never ranked.";
  if (r.pairs.length < r.min_pairs) return `Needs ${r.min_pairs} paired trials to be ranked.`;
  return "Needs reviewed evidence to be ranked.";
}

function RunCard({ run, rank, all, title, canRepeat, canReview, focused, onRepeat }: {
  run: Run; rank?: number; all: Run[]; title: string; canRepeat: boolean; canReview: boolean; focused: boolean; onRepeat: () => void;
}) {
  const g = gain(run);
  const repeats = all.filter((r) => r.repeat_of === run.id && r.state !== "pending" && r.state !== "rejected");
  const agreed = repeats.filter((r) => r.agrees).length;
  const [watching, setWatching] = useState(focused);   // a shared link opens on the motion
  const share = run.params
    ? `My ${g.better ? `design got ${g.percent ?? g.text}` : "design lost to the baseline"} in simulation on “${title}” at Last Drop Lab. Can you beat it?`
    : g.better
    ? `I got ${g.percent ?? g.text} on “${title}” at Last Drop Lab. Can you repeat it?`
    : `My test on “${title}” did not beat the baseline. Can you do better?`;
  return (
    <div className={`post ${focused ? "target" : ""}`} id={`run-${run.id}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <small>
          {rank && <>#{rank} · </>}
          <Link href={`/u/${run.performer}`}>@{run.performer}</Link> · {when(run.created)}
        </small>
        <span className="row">
          {agreed > 0 && <span className="tag replicated">Repeated ×{agreed}</span>}
          {run.repeat_of && <span className="tag">{run.agrees ? "Repeat · agrees" : "Repeat · disagrees"}</span>}
          <span className={`tag ${run.state}`}>{stateLabel[run.state]}</span>
        </span>
      </div>
      <p className="big">{g.text}{g.percent && <> · {g.percent}</>}</p>
      <p>
        {run.design_title
          ? <><b>{run.design_title}</b> revision {run.revision_number} · {approachLabel[run.approach as keyof typeof approachLabel]}</>
          : run.params
            ? <><b>Model run</b> · {inputs(run.params)} · computed here, not measured</>
            : <b>Quick comparison</b>}
        <br />
        {run.statistic === "median" ? "Median" : "Mean"} {fmt(run.baseline)} → {fmt(run.variant)} {run.unit} over {run.pairs.length} paired trial{run.pairs.length === 1 ? "" : "s"} ·
        won {run.wins}, tied {run.ties}, lost {run.losses} ·
        spread {fmt(run.spread[0])} / {fmt(run.spread[1])} · method v{run.protocol_version}
        {run.kind === "physical" && <> · {run.failed ? `${run.failed} failed attempt${run.failed === 1 ? "" : "s"}` : "no failed attempts reported"}</>}
        {run.conditions && <><br />Conditions: {run.conditions}</>}
      </p>
      {run.has_replay && (watching
        ? <Replay run={run.id} />
        : <p><button type="button" onClick={() => setWatching(true)}>▶ Watch the simulation</button></p>)}
      <details>
        <summary className="muted">Raw trials and notes</summary>
        <table>
          <thead><tr><th>Trial</th><th>Baseline</th><th>Design</th></tr></thead>
          <tbody>{run.pairs.map(([b, v], i) => <tr key={i}><td>{i + 1}</td><td>{b}</td><td>{v}</td></tr>)}</tbody>
        </table>
        <p>{run.notes}</p>
      </details>
      {run.evidence.length > 0 && (
        <div className="thumbs">
          {run.evidence.map((e) => (
            <a key={e.id} href={`/api/v1/assets/${e.id}`} target="_blank" rel="noopener">
              {e.mime.startsWith("image/")
                ? <img src={`/api/v1/assets/${e.id}`} alt={`Evidence: ${e.name || "photo"}`} loading="lazy" />
                : <span className="tag">{e.mime === "video/mp4" ? "▶ Video" : "◈ 3D model"}</span>}
            </a>
          ))}
        </div>
      )}
      {!rank && <p className="muted">{unrankedReason(run)}</p>}
      <div className="row" style={{ marginTop: 10 }}>
        {canRepeat && !run.params && run.state === "accepted" && !run.mine && !run.repeat_of && (
          <><button type="button" onClick={onRepeat}>⟳ Repeat this test</button><span className="muted">Earns 3 credits, whether you agree or not.</span></>
        )}
        {run.state !== "pending" && run.state !== "rejected" && (
          <Share path={`/c/${run.challenge}/results?run=${run.id}`} text={share} label={!run.mine ? "Share" : run.params ? "Dare a friend to beat it" : "Dare a friend to repeat it"} />
        )}
        {canReview && run.state === "pending" && !run.mine && <Link href="/review" className="btn">Review this run →</Link>}
        {!run.mine && <ReportButton kind="run" target={run.id} />}
      </div>
    </div>
  );
}

/**
 * The plain-language summary of a confirmed challenge: what worked, who checked it, and what did less well.
 * Built only from the current physical ranking, so it can never say more than the reviewed results do.
 */
function CaseStudy({ title, id, runs }: { title: string; id: string; runs: Run[] }) {
  const lead = runs.find((r) => !r.repeat_of && runs.some((x) => x.repeat_of === r.id && x.agrees));
  if (!lead) return null;
  const name = (r: Run) => r.design_title ?? "A quick comparison";
  const size = (r: Run) => `${gain(r).text}${gain(r).percent ? ` (${gain(r).percent})` : ""}`;
  const checks = runs.filter((r) => r.repeat_of === lead.id);
  const others = runs.filter((r) => !r.repeat_of && r.id !== lead.id && name(r) !== name(lead));
  const agreed = checks.filter((r) => r.agrees);
  const films = [lead, ...agreed].flatMap((r) => r.evidence.filter((e) => e.mime === "video/mp4").map((e) => ({ ...e, by: r.performer })));
  const summary = `${name(lead)}: ${size(lead)} on “${title}”, measured by @${lead.performer} and repeated by ${agreed.map((r) => `@${r.performer}`).join(", ")}.`;
  return (
    <section className="callout" aria-label="Case study">
      <small>Case study · independently repeated</small>
      <p style={{ margin: "8px 0" }}>
        <b>What worked:</b> {name(lead)}, {size(lead)}. Measured by <Link href={`/u/${lead.performer}`}>@{lead.performer}</Link>
        {agreed.map((r) => <span key={r.id}>, repeated by <Link href={`/u/${r.performer}`}>@{r.performer}</Link> ({gain(r).percent ?? gain(r).text})</span>)}.
      </p>
      {checks.length > agreed.length && (
        <p style={{ margin: "8px 0" }}><b>Not everyone agreed:</b> {checks.length - agreed.length === 1 ? "one repeat" : `${checks.length - agreed.length} repeats`} got a different answer. Disagreements stay on the record below.</p>
      )}
      {others.length > 0 && (
        <p style={{ margin: "8px 0" }}>
          <b>Also tried:</b> {others.map((r) => `${name(r)}, ${size(r)}`).join("; ")}.
        </p>
      )}
      {films.map((f, i) => (
        <figure key={f.id} style={{ margin: "12px 0" }}>
          <video controls playsInline preload="metadata" src={`/api/v1/assets/${f.id}`} style={{ width: "100%", maxHeight: 420, background: "#222723" }} />
          <figcaption className="muted">{f.by === lead.performer ? "The original test" : "The repeat"}, filmed by @{f.by}{i === 0 && ". Checked by a reviewer"}</figcaption>
        </figure>
      ))}
      <Share path={`/c/${id}/results`} label="Share the finding" text={summary} />
    </section>
  );
}

export default function Results({ item, go, focus, reload }: PanelProps) {
  const posted = useSearchParams().get("posted");
  const { user } = useAuth();
  const [data, setData] = useState<{ items: Run[]; rankings: Ranking[] } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api<{ items: Run[]; rankings: Ranking[] }>(`/challenges/${item.id}/runs`)
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(message(e)));
  }, [item.id]);
  useEffect(load, [load, user?.id]);
  useEffect(() => {
    if (posted) reload();   // refresh the tab count after posting
  }, [posted, reload]);
  useEffect(() => {
    if (data && focus) document.getElementById(`run-${focus}`)?.scrollIntoView({ block: "center" });
  }, [data, focus]);

  if (error) return <><p role="alert">{error}</p><button type="button" onClick={load}>Retry</button></>;
  if (!data) return <p className="muted">Loading results…</p>;
  const byId = new Map(data.items.map((r) => [r.id, r]));
  const ranked = new Set(data.rankings.flatMap((b) => b.run_ids));
  const rest = data.items.filter((r) => !ranked.has(r.id));
  const card = (run: Run, rank?: number, current = true) => (
    <RunCard key={run.id} run={run} rank={rank} all={data.items} title={item.title} focused={focus === run.id}
      canRepeat={current && item.can.participate} canReview={item.can.review} onRepeat={() => go("test", `?repeat=${run.id}`)} />
  );
  const board = (b: Ranking) => b.run_ids.map((id, i) => card(byId.get(id)!, i + 1, b.current));
  return (
    <>
      {posted && focus && byId.get(focus)?.mine && (
        <div className="callout warm" role="status">
          <b>Posted: {gain(byId.get(focus)!).text}{gain(byId.get(focus)!).percent && ` · ${gain(byId.get(focus)!).percent}`}.</b>{" "}
          A reviewer will check it before it appears publicly. Until then only you can see it.
          <p style={{ margin: "10px 0 6px" }}>While you wait, pass the problem on. A result only counts for more when someone else repeats it.</p>
          <Share path={`/c/${item.id}`} label="Challenge a friend"
            text={`I just tested “${item.title}” on Last Drop Lab. Think you can beat my fix?`} />
        </div>
      )}
      {!posted && focus && byId.get(focus)?.mine && byId.get(focus)!.state === "accepted" && (
        <div className="callout" role="status">
          <b>Your result is live: {gain(byId.get(focus)!).text}.</b>{" "}
          {byId.get(focus)!.params ? "It was computed, not measured. Build it and find out whether real life agrees."
            : byId.get(focus)!.repeat_of ? "Thanks for checking someone else’s work." : "It counts for more once another maker repeats it."}
          <p style={{ margin: "10px 0 0" }}>
            {byId.get(focus)!.params ? <button type="button" onClick={() => go("test")}>Test it for real →</button> : <Share path={`/c/${item.id}/results?run=${focus}`} label={byId.get(focus)!.repeat_of ? "Share your repeat" : "Ask someone to repeat it"}
              text={`I measured ${gain(byId.get(focus)!).text} on “${item.title}” at Last Drop Lab. Can you repeat it?`} />}
          </p>
        </div>
      )}
      {item.status === "replicated" && (
        <CaseStudy title={item.title} id={item.id} runs={data.rankings.filter((b) => b.current && b.kind === "physical")
          .flatMap((b) => b.run_ids.map((rid) => byId.get(rid)!))} />
      )}
      <h3>Results</h3>
      <p className="muted">
        Rankings only compare reviewed, evidence-backed runs under the same method. Votes never affect them.
      </p>
      {data.rankings.filter((b) => b.current).map((b) => (
        <section key={b.kind} aria-label={`${kindLabel[b.kind]} ranking`}>
          <small>{kindLabel[b.kind]} · method v{b.protocol_version}</small>
          {board(b)}
        </section>
      ))}
      {rest.length > 0 && (
        <section aria-label="Other runs">
          <small>Not ranked</small>
          {rest.map((r) => card(r))}
        </section>
      )}
      {!data.items.length && <p>No results yet. The first accepted result goes straight to #1 with your name on it.</p>}
      {data.rankings.filter((b) => !b.current).map((b) => (
        <details key={`${b.protocol_version}-${b.kind}`}>
          <summary className="label">Historical · method v{b.protocol_version} · {kindLabel[b.kind]}</summary>
          {board(b)}
        </details>
      ))}
      {item.can.participate && (
        <p><button type="button" className="orange" onClick={() => go("test")}>Add a result →</button></p>
      )}
    </>
  );
}
