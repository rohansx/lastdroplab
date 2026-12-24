import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Research shelf",
  description: "Studies behind the challenges: how each was tested, what could be wrong with it, and what you can try yourself.",
};

type Study = {
  title: string; evidence: string; summary: string; method: string; doubt: string; reuse: string;
  source: { href: string; label: string }; tryIt: { href: string; label: string };
};

// ponytail: a few curated entries in code; move them to a table when editors need to add studies without a release.
const studies: Study[] = [
  {
    title: "Turn the table", evidence: "Mathematical proof",
    summary: "A square table with four equal legs can be made steady on uneven ground by turning it on the spot, by less than a quarter turn. The ground has to be continuous, with slopes of no more than 15 degrees.",
    method: "A proof, not an experiment. Turning by a quarter swaps the two diagonals, so somewhere in between they have to match.",
    doubt: "It needs smooth ground. A raised tile edge or a step breaks it, and so does one short leg. The lab’s three floors are made up, and nobody here has tried it with a real chair yet.",
    reuse: "Linked and summarised here. The lab wrote its own model.",
    source: { href: "https://arxiv.org/abs/math-ph/0510065", label: "André Martin, On the stability of four legged tables" },
    tryIt: { href: "/c/71/test", label: "Turn the chair" },
  },
  {
    title: "How a mug of hot water cools", evidence: "One measured cup",
    summary: "Someone poured 14 cubic inches of just-boiled water into a 3-inch mug and wrote down its temperature every five minutes. It fell from 87 °C to 48 °C between minutes 5 and 40.",
    method: "The lab’s cooling model uses textbook formulas for convection, radiation and evaporation, with nothing adjusted to fit. It stays within 1.5 °C of all seven later readings.",
    doubt: "It is one mug, from coursework, with no wall thickness or humidity given. It does not test the model’s main claim, that a thick cup needs warming first. Nobody here has measured that yet.",
    reuse: "No licence is stated, so the lab links to it. The seven readings appear in our tests as facts.",
    source: { href: "https://jwilson.coe.uga.edu/emt668/EMAT6680.2002.Fall/Ledford/ledford12/cooled%20_data.html", label: "Ledford, University of Georgia" },
    tryIt: { href: "/c/80/test", label: "Design a cup" },
  },
  {
    title: "Slip or tip?", evidence: "Formula",
    summary: "On a surface that slowly tilts, a cup slides when the slope beats friction and tips when its weight passes the edge of its base. A wider base stops helping once the cup slides first.",
    method: "A textbook statics result. The lab's model averages the angle of first motion over three assumed friction values.",
    doubt: "Real cups are filled, bumped and set on wet tables. The model covers none of that, and nobody here has checked it against a real tilt test yet.",
    reuse: "The formula is free to use. The lab's version is in its open code.",
    source: { href: "https://engineeringstatics.org/Chapter_09-slipping-vs--tipping.html", label: "Engineering Statics, chapter 9" },
    tryIt: { href: "/c/68/test", label: "Run the cup model" },
  },
  {
    title: "Poseidon’s Kiss", evidence: "2D simulation",
    summary: "A study of toilet splashback. Its best computer-designed bowl cut high splashes from 17 to 8 in 120 simulated drops, while the typical splash barely changed. Two connected sheets of paper lowered the splash in 115 of 150 drops. One sheet made no reliable difference.",
    method: "A two-dimensional fluid solver, with designs tested on drops the search had not seen, then rebuilt with four sets of compiler settings.",
    doubt: "No physical toilets were involved. The bowl result is not statistically firm (p = 0.09), and an independent review found it also depends on how the falling object moves.",
    reuse: "No licence is stated, so the lab links to it and copies nothing.",
    source: { href: "https://github.com/noclipepe/poseidons-kiss", label: "Read the study and its review" },
    tryIt: { href: "/c/11", label: "Test rim angles on a miniature bowl" },
  },
  {
    title: "Paper gliders", evidence: "Background",
    summary: "Lift depends on air density, speed, wing area and a lift coefficient that has to be measured for each shape. For a folded sheet of paper, nobody has handed us that number.",
    method: "A reference on the lift equation, not a study of paper planes.",
    doubt: "Without measured coefficients any predicted distance would be a guess, so the lab does not show one.",
    reuse: "Linked as background reading.",
    source: { href: "https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/", label: "NASA, the lift equation" },
    tryIt: { href: "/c/70", label: "Measure real throws" },
  },
];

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
