"use client";
import Link from "next/link";
import { Signal, VoteButton } from "../../components/Signals";
import { pct } from "../../lib/api";
import { ReportButton, Share } from "./Share";
import type { PanelProps } from "./Workbench";

const path = ["open", "testing", "replicated"];
const stepLabel = ["Open", "First result", "Independently repeated"];

export default function Brief({ item, go }: PanelProps) {
  const at = path.indexOf(item.status);
  const live = item.can.participate;
  const protocol = item.protocol;
  return (
    <>
      <h3>The problem</h3>
      <p>{item.brief}</p>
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
      {item.status === "archived" && (
        <div className="callout warm"><b>Archived.</b> {item.review_note || "This challenge is closed to new activity."}</div>
      )}
      <dl className="kv">
        <dt>{protocol?.direction === "higher" ? "Maximise" : "Minimise"}</dt>
        <dd>{item.metric || "A reviewer will help define the measurement."}</dd>
        {protocol && (
          <>
            <dt>Fair test</dt>
            <dd>
              At least {protocol.min_pairs} paired trials{protocol.evidence_required ? ", with a photo or video as evidence" : ""}.
              Method v{protocol.version}.
            </dd>
          </>
        )}
        {protocol?.method && (<><dt>How to test</dt><dd>{protocol.method}</dd></>)}
        <dt>Proposed by</dt>
        <dd>{item.author_handle ? <Link href={`/u/${item.author_handle}`}>@{item.author_handle}</Link> : "Last Drop Lab"}</dd>
        {item.best_percent !== null && item.best_percent > 0 && (
          <>
            <dt>Best so far</dt>
            <dd><span className="win">{pct(item.best_percent)} better</span> than baseline</dd>
          </>
        )}
      </dl>
      {at >= 0 && (
        <div className="steps" aria-label={`Progress: ${stepLabel[at]}`}>
          {stepLabel.map((s, i) => <span key={s} className={i < at ? "done" : i === at ? "now" : ""}>{s}</span>)}
        </div>
      )}
      {live && (
        <>
          <div className="row" style={{ margin: "18px 0" }}>
            <button type="button" className="orange" onClick={() => go("test")}>Start test →</button>
            <VoteButton id={item.id} voted={item.voted} votes={item.votes} />
            <Signal id={item.id} kind="follow" on={item.following} title="Follow: get updates on replies and results"
              label={(on) => (on ? "✓ Following" : "Follow")} />
            <Signal id={item.id} kind="save" on={item.saved} title="Save: a private bookmark in My lab"
              label={(on) => (on ? "★ Saved" : "☆ Save")} />
          </div>
          <p className="muted">
            An upvote asks the lab to work on this. Following sends you updates. Saving is private.
          </p>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 18 }}>
            <Share path={`/c/${item.id}`} text={`${item.title}: can you fix it and prove it? Last Drop Lab`} />
            <ReportButton kind="challenge" target={item.id} />
          </div>
        </>
      )}
    </>
  );
}
