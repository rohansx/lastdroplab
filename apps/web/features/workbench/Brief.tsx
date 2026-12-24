"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Signal, VoteButton } from "../../components/Signals";
import PlanList from "../../components/PlanList";
import { api, message, num, pct } from "../../lib/api";
import { useGate } from "../../lib/auth";
import SketchFigure from "../sketch/SketchFigure";
import { validate } from "../sketch/scene";
import { track } from "../../lib/track";
import { LifecycleTools } from "./ReviewerTools";
import { ReportButton, Share } from "./Share";
import type { PanelProps } from "./Workbench";

const path = ["open", "testing", "replicated"];
const stepLabel = ["Open", "First result", "Independently repeated"];

export default function Brief({ item, go, reload }: PanelProps) {
  const [muted, setMuted] = useState(item.muted);
  useEffect(() => setMuted(item.muted), [item.muted]);
  const [error, setError] = useState("");
  useEffect(() => track("brief_opened", item.id), [item.id]);
  function toggleMute() {
    api<{ muted: boolean }>(`/challenges/${item.id}/follow`, "PATCH", { muted: !muted })
      .then((r) => setMuted(r.muted))
      .catch((e) => setError(message(e)));
  }
  const gate = useGate();
  const router = useRouter();
  function fork() {
    api<{ id: string }>(`/challenges/${item.id}/fork`, "POST")
      .then((r) => router.push(`/submit?draft=${r.id}`))
      .catch((e) => setError(message(e)));
  }
  const at = path.indexOf(item.status);
  const live = item.can.participate;
  const protocol = item.protocol;
  return (
    <>
      <h3>The problem</h3>
      <p>{item.brief}</p>
      {validate(item.scene) && (
        <figure className="figure" style={{ marginBottom: 16 }}>
          <SketchFigure scene={item.scene} size="full" caption={`FIG. ${num(item)} · SKETCH ONLY`} />
        </figure>
      )}
      {item.status === "draft" && (
        <div className="callout warm">
          <b>Draft, visible only to you.</b>
          {item.review_note && <p>Reviewer note: {item.review_note}</p>}
          <p><Link href={`/submit?draft=${item.id}`} className="btn">Edit and submit →</Link></p>
        </div>
      )}
      {item.status === "submitted" && (
        <div className="callout warm">
          <b>Waiting for review.</b> An editor checks for duplicates, safety and a fair measurement before publishing.
        </div>
      )}
      {item.status === "replicated" && (
        <div className="callout">
          <b>Independently repeated.</b> A different maker rebuilt the leading design, ran the same method and got a
          matching result.
          <div style={{ marginTop: 8 }}><button type="button" className="mini" onClick={() => go("results")}>See the evidence →</button></div>
        </div>
      )}
      {item.status === "archived" && (
        <div className="callout warm">
          {item.merged
            ? <><b>Merged.</b> This continues in <Link href={`/c/${item.merged.id}`}>{item.merged.title} →</Link> {item.review_note}</>
            : <><b>Archived.</b> {item.review_note || "This challenge is closed to new activity."}</>}
        </div>
      )}
      <dl className="kv">
        <dt>{protocol?.direction === "higher" ? "Maximise" : "Minimise"}</dt>
        <dd>{item.metric || "A reviewer will help define the measurement."}</dd>
        {protocol && (
          <>
            <dt>Fair test</dt>
            <dd>
              At least {protocol.min_pairs} paired trials, scored on the {protocol.statistic}{protocol.evidence_required ? ", with a photo or video as evidence" : ""}.
              Method v{protocol.version}.
            </dd>
          </>
        )}
        {protocol?.method && (<><dt>How to test</dt><dd>{protocol.method}</dd></>)}
        {item.parent && (<><dt>Forked from</dt><dd><Link href={`/c/${item.parent.id}`}>{item.parent.title}</Link></dd></>)}
        <dt>Proposed by</dt>
        <dd>{item.author_handle ? <Link href={`/u/${item.author_handle}`}>@{item.author_handle}</Link> : "Last Drop Lab"}</dd>
        {item.sponsor && (
          <>
            <dt>Sponsored by</dt>
            <dd>
              {item.sponsor_url ? <a href={item.sponsor_url} rel="sponsored nofollow noopener" target="_blank">{item.sponsor} ↗</a> : item.sponsor}
              <span className="muted"> · Sponsors fund a brief. They cannot review results or change rankings.</span>
            </dd>
          </>
        )}
        {item.best_percent !== null && item.best_percent > 0 && (
          <>
            <dt>Best so far</dt>
            <dd><span className="win">{pct(item.best_percent)} better</span> than baseline</dd>
          </>
        )}
      </dl>
      <PlanList plan={item.plan} />
      {at >= 0 && (
        <div className="steps" aria-label={`Progress: ${stepLabel[at]}`}>
          {stepLabel.map((s, i) => <span key={s} className={i < at ? "done" : i === at ? "now" : ""}>{s}</span>)}
        </div>
      )}
      {live && (
        <>
          <div className="row" style={{ margin: "18px 0" }}>
            {item.status === "testing" ? (
              <>
                {/* One repeat away from a confirmed result: that is the most valuable thing a visitor can do here. */}
                <button type="button" className="orange" onClick={() => go("results")}>Repeat the leading result →</button>
                <button type="button" onClick={() => go("test")}>Test your own idea</button>
              </>
            ) : (
              <button type="button" className="orange" onClick={() => go("test")}>Start test →</button>
            )}
            <VoteButton id={item.id} voted={item.voted} votes={item.votes} />
            <Signal id={item.id} kind="follow" on={item.following} title="Follow: get updates on replies and results" onChange={reload}
              label={(on) => (on ? "✓ Following" : "Follow")} />
            <Signal id={item.id} kind="save" on={item.saved} title="Save: a private bookmark in My notebook"
              label={(on) => (on ? "★ Saved" : "☆ Save")} />
          </div>
          <p className="muted">
            An upvote asks the lab to work on this. Following sends you updates. Saving is private.
            {item.following && (
              <> <button type="button" className="mini plain" aria-pressed={muted} onClick={toggleMute}>
                {muted ? "Updates muted · unmute" : "Mute updates"}
              </button></>
            )}
          </p>
          <p role="alert">{error}</p>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 18 }}>
            <Share path={`/c/${item.id}`} text={`${item.title}: can you fix it and prove it? Last Drop Lab`} />
            <span className="row">
              <button type="button" className="mini" title="Copy this brief into a private draft you can change" onClick={() => gate(fork)}>⑂ Fork this brief</button>
              <ReportButton kind="challenge" target={item.id} />
            </span>
          </div>
        </>
      )}
      {item.can.review && item.status !== "draft" && item.status !== "submitted" && <LifecycleTools item={item} reload={reload} />}
    </>
  );
}
