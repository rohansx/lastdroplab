"use client";
import { fmt, gain, type Protocol } from "../../lib/api";

export type Pair = [string, string];

/** Parse what was typed. Returns null while any cell is empty or not a number. */
export function readings(pairs: Pair[]): [number, number][] | null {
  const out = pairs.map(([b, v]) => [Number(b), Number(v)] as [number, number]);
  const complete = pairs.every(([b, v]) => b.trim() !== "" && v.trim() !== "") && out.flat().every(Number.isFinite);
  return complete ? out : null;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Paired trial entry with a live preview. The preview is a convenience: the score that counts is computed
 * by the server when the run is posted.
 */
export default function Trials({ pairs, onChange, protocol }: {
  pairs: Pair[];
  onChange: (pairs: Pair[]) => void;
  protocol: Protocol;
}) {
  const unit = protocol.unit ? `, ${protocol.unit}` : "";
  const set = (row: number, col: 0 | 1, value: string) =>
    onChange(pairs.map((p, i) => (i === row ? (col === 0 ? [value, p[1]] : [p[0], value]) : p)));
  const values = readings(pairs);
  let preview = null;
  if (values) {
    const baseline = mean(values.map((p) => p[0]));
    const variant = mean(values.map((p) => p[1]));
    const improvement = protocol.direction === "lower" ? baseline - variant : variant - baseline;
    const percent = protocol.scale === "ratio" && baseline > 0 ? (100 * improvement) / baseline : null;
    const g = gain({ improvement, percent, unit: protocol.unit, direction: protocol.direction });
    preview = (
      <p className="callout" aria-live="polite">
        Mean {fmt(baseline)} → {fmt(variant)}{unit}. <b>{g.text}</b>
        {g.percent && <> · {g.percent} {g.better ? "better" : "worse"}</>}
        {values.length < protocol.min_pairs && <> · Add {protocol.min_pairs - values.length} more to be ranked.</>}
      </p>
    );
  }
  return (
    <>
      <table>
        <thead>
          <tr><th aria-label="Trial">#</th><th>Baseline{unit}</th><th>Your design{unit}</th><th /></tr>
        </thead>
        <tbody>
          {pairs.map(([b, v], i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              {[b, v].map((value, col) => (
                <td key={col}>
                  <input type="number" step="any" inputMode="decimal" required value={value}
                    min={protocol.scale === "ratio" ? 0 : undefined}
                    aria-label={`Trial ${i + 1} ${col ? "your design" : "baseline"}`}
                    onChange={(e) => set(i, col as 0 | 1, e.target.value)} />
                </td>
              ))}
              <td>
                {pairs.length > 1 && (
                  <button type="button" className="mini plain" aria-label={`Remove trial ${i + 1}`}
                    onClick={() => onChange(pairs.filter((_, n) => n !== i))}>✕</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pairs.length < 20 && (
        <button type="button" className="mini" onClick={() => onChange([...pairs, ["", ""]])}>＋ Add a trial</button>
      )}
      {preview}
    </>
  );
}
