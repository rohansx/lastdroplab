import { useId } from "react";
import { TEMPLATES, validate } from "./scene";
import { Defs, DRAW, type Ids } from "./templates";

/**
 * Draws a saved scene. An unknown or invalid scene draws nothing rather than guessing, and the caller
 * shows its placeholder. Parameters can be overridden for a live preview; they are clamped to the template's range.
 */
export default function SketchFigure({ scene, size = "card", params, caption }: {
  scene: unknown;
  size?: "card" | "full";
  params?: Record<string, number>;
  caption?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const valid = validate(scene);
  if (!valid) return null;
  const spec = TEMPLATES[valid.template], art = DRAW[valid.template];
  const p = { ...valid.params };
  for (const [k, r] of Object.entries(spec.params)) {
    if (params && Number.isFinite(params[k])) p[k] = Math.min(r.max, Math.max(r.min, params[k]));
  }
  const full = size === "full" && Boolean(art.full);
  const ids: Ids = { hatch: `h${uid}`, cross: `c${uid}`, rough: `r${uid}`, tip: `t${uid}` };
  return (
    <svg viewBox={full ? "0 0 640 345" : "0 0 380 185"} role="img" aria-label={spec.alt(p)} className="sketch-svg" data-template={valid.template}>
      <Defs ids={ids} seed={valid.seed} dense={size === "full"} />
      {art.draw(p, ids, full)}
      {caption && <text x={full ? 40 : 14} y={full ? 321 : 166} className={full ? "fig-id" : "pen small"}>{caption}</text>}
    </svg>
  );
}
