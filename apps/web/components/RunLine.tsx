import Link from "next/link";
import { gain, type Run } from "../lib/api";

/** One-line summary of a run for lists outside the workbench. */
export default function RunLine({ run }: { run: Run }) {
  const g = gain(run);
  return (
    <div className="line">
      <Link href={`/c/${run.challenge}/results?run=${run.id}`}>{run.challenge_title}</Link>
      <span>{g.text}{g.percent && ` · ${g.percent}`}</span>
      {run.repeat_of && <span className="tag">Repeat</span>}
      <span className={`tag ${run.state}`}>{run.state}</span>
    </div>
  );
}
