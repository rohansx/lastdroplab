import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "How it works" };

const steps = [
  ["Discover", "Search by problem or category. Upvote the ones you want the lab to work on."],
  ["Submit", "Describe an annoyance. We suggest similar challenges first, and a reviewer can help define the measurement."],
  ["Review", "An editor checks duplicates, feasibility and safety, then publishes the brief with a frozen test method."],
  ["Build", "Post a sketch, a prototype or a model. Label it human, AI-assisted or nature-inspired and credit your sources."],
  ["Compare", "Enter paired trials. The site shows raw readings, means, spread, method version and evidence side by side."],
  ["Repeat", "A different maker rebuilds the design and runs the same method. Disagreements stay visible."],
  ["Publish", "A repeated result becomes a case study, including the designs that did not work."],
];

export default function How() {
  return (
    <div className="page">
      <div className="panel">
        <small>The lab rules</small>
        <h2 style={{ margin: "12px 0 6px" }}>How it works</h2>
        <p>Every challenge answers three questions. What should improve? How do we measure it? Can another person reproduce the result?</p>
        <dl className="kv">
          {steps.map(([name, text], i) => (
            <div key={name} style={{ display: "contents" }}><dt>{i + 1} {name}</dt><dd>{text}</dd></div>
          ))}
        </dl>
        <h3 style={{ marginTop: 26 }}>Three kinds of evidence</h3>
        <p>
          An <b>illustration</b> shows a concept, like the animated splash on the home page. A <b>simulation</b> is computed.
          A <b>physical test</b> is built and measured. They are never mixed on one leaderboard, and only reviewed,
          evidence-backed runs are ranked.
        </p>
        <h3>Three different buttons</h3>
        <p>An upvote asks us to work on a problem. Following sends you updates. Saving is a private bookmark. None of them change a measured score.</p>
        <p>
          <Link href="/#board" className="btn orange">Pick a challenge →</Link>{" "}
          <Link href="/submit" className="btn">Create experiment</Link>
        </p>
      </div>
    </div>
  );
}
