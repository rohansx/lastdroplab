/**
 * A scene is the saved description of a drawing: which registered template, which version, which numbers.
 * It carries no markup. The same scene draws the board card, the workbench figure and the shared result.
 */
export const INK = "#222723";
export const BLUE = "#214ac3";
export const PAPER = "#fffef7";

export type Scene = {
  schemaVersion: 1; template: string; templateVersion: number; styleVersion: 1; seed: number;
  params: Record<string, number>; mode: "preview";
};
export type Range = { label: string; unit: string; min: number; max: number; default: number };
export type TemplateSpec = { version: number; title: string; alt: (p: Record<string, number>) => string; params: Record<string, Range> };

/** Mirrors SCENES in apps/api/lab/templates.py. The API refuses anything not listed there. */
export const TEMPLATES: Record<string, TemplateSpec> = {
  "paper-dart": {
    version: 1, title: "Paper dart",
    alt: (p) => `Sketch of a folded paper dart pitched up ${p.launchDeg} degrees, with the wing crease and wingtip marked`,
    params: { launchDeg: { label: "Pitch", unit: "°", min: 0, max: 35, default: 18 } },
  },
  pendulum: {
    version: 1, title: "Pendulum",
    alt: (p) => `Sketch of a pendulum held ${p.angleDeg} degrees from vertical`,
    params: { angleDeg: { label: "Release angle", unit: "°", min: 0, max: 60, default: 25 } },
  },
  "spoon-splash": { version: 1, title: "Spoon under a tap", alt: () => "Sketch of water from a tap splashing off a spoon", params: {} },
  "chai-biscuit": { version: 1, title: "Biscuit in a cup", alt: () => "Sketch of a biscuit dipped into a cup of tea", params: {} },
  "cup-tilt": { version: 1, title: "Tilted cup", alt: () => "Sketch of a cup on a tilted surface with its centre of mass marked", params: {} },
  "fan-blades": { version: 1, title: "Fan", alt: () => "Sketch of a three-blade fan", params: {} },
  "square-wheel": { version: 1, title: "Square wheel", alt: () => "Sketch of a square wheel on its axle", params: {} },
};

/** Returns the scene if it is one this build can draw, else null. Unknown templates, fields and numbers are refused. */
export function validate(input: unknown): Scene | null {
  if (!input || typeof input !== "object") return null;
  const s = input as Record<string, unknown>;
  const keys = ["schemaVersion", "template", "templateVersion", "styleVersion", "seed", "params", "mode"];
  if (Object.keys(s).length !== keys.length || !keys.every((k) => k in s)) return null;
  const spec = typeof s.template === "string" && Object.hasOwn(TEMPLATES, s.template) ? TEMPLATES[s.template] : null;
  if (!spec || s.schemaVersion !== 1 || s.styleVersion !== 1 || s.templateVersion !== spec.version || s.mode !== "preview") return null;
  if (!Number.isInteger(s.seed) || (s.seed as number) < 1 || (s.seed as number) > 9999) return null;
  const params = s.params as Record<string, unknown> | null;
  if (!params || typeof params !== "object" || Object.keys(params).length !== Object.keys(spec.params).length) return null;
  for (const [name, range] of Object.entries(spec.params)) {
    const v = params[name];
    if (typeof v !== "number" || !Number.isFinite(v) || v < range.min || v > range.max) return null;
  }
  return s as unknown as Scene;
}

export function scene(template: string, seed: number, params: Record<string, number> = {}): Scene {
  const spec = TEMPLATES[template];
  const defaults = Object.fromEntries(Object.entries(spec.params).map(([k, r]) => [k, r.default]));
  return { schemaVersion: 1, template, templateVersion: spec.version, styleVersion: 1, seed, params: { ...defaults, ...params }, mode: "preview" };
}
