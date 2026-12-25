import type { Metadata } from "next";
import Link from "next/link";
import { studies } from "../../features/research/studies";

export const metadata: Metadata = {
  title: "Research shelf",
  description: "Studies behind the challenges: how each was tested, what could be wrong with it, and what you can try yourself.",
};

export default function Research() {
  return (
    <div className="page">
      <small className="blue">Research shelf</small>
      <h2 style={{ margin: "12px 0 6px" }}>What can we reproduce?</h2>
      <p>Studies behind the challenges, with what might be wrong with each. Figures are the authors’ own. The lab has not repeated them.</p>
      {studies.map((s) => (
        <article key={s.title} className="panel" style={{ marginTop: 20 }} aria-label={s.title}>
          <span className="tag">{s.evidence}</span>
          <h3 style={{ margin: "12px 0 6px" }}>{s.title}</h3>
          <p>{s.summary}</p>
          <dl className="kv">
            <dt>How</dt><dd>{s.method}</dd>
            <dt>Doubts</dt><dd>{s.doubt}</dd>
            <dt>Reuse</dt><dd>{s.reuse}</dd>
          </dl>
          <div className="row">
            <Link href={s.tryIt.href} className="btn dark">{s.tryIt.label} →</Link>
            <a href={s.source.href} target="_blank" rel="noopener">{s.source.label} ↗<span className="sr"> (opens another site)</span></a>
          </div>
        </article>
      ))}
    </div>
  );
}
