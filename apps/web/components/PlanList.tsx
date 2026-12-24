import { planFields, type Plan } from "../lib/api";

/** The filled-in plan fields, folded away. Renders nothing when the creator left them all empty. */
export default function PlanList({ plan }: { plan: Partial<Plan> | null }) {
  const filled = planFields.filter(([key]) => plan?.[key]);
  if (!filled.length) return null;
  return (
    <details>
      <summary className="label">The creator’s plan</summary>
      <dl className="kv">
        {filled.map(([key, label]) => (
          <div key={key} style={{ display: "contents" }}><dt>{label}</dt><dd>{plan![key]}</dd></div>
        ))}
      </dl>
    </details>
  );
}
