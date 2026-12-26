/** A copy of _walk in apps/api/lab/templates.py, for the live preview and the picture. The saved score is always the server's. */
type Inputs = Record<string, number>;
const G = 9.81, SWAY = 0.005, DAMP = 0.02;
export const ROOTS = [1.8412, 5.3314, 8.5363], STEPS = [1.5, 1.9, 2.3], SECONDS = 5;      // steps a second

/** Depth of the tea in metres. */
export const deepOf = (p: Inputs): number => p.tea_ml / 1e6 / (Math.PI * (p.mouth_mm / 2000) ** 2);

/** How far, in metres, each of the three waves lifts the tea at the back wall, as a function of time, starting from still. */
export function waves(p: Inputs, steps: number): ((t: number) => number)[] {
  const r = p.mouth_mm / 2000, deep = deepOf(p), w = 2 * Math.PI * steps;
  return ROOTS.map((e) => {
    const own = Math.sqrt(((G * e) / r) * Math.tanh((e * deep) / r)), push = ((2 / (e * e - 1)) * r * own * own * SWAY * w * w) / G;
    const lag = own * own - w * w, slow = DAMP * own, size = lag * lag + (2 * slow * w) ** 2, swing = own * Math.sqrt(1 - DAMP * DAMP);
    const a = (push * lag) / size, b = (-2 * push * slow * w) / size, c = (-slow * b - a * w) / swing;
    return (t) => a * Math.sin(w * t) + b * Math.cos(w * t) + Math.exp(-slow * t) * (c * Math.sin(swing * t) - b * Math.cos(swing * t));
  });
}
/** Where the cup is, in metres, along the way you walk, once the walking itself is taken off. */
export const sway = (steps: number, t: number): number => -SWAY * Math.sin(2 * Math.PI * steps * t);

/** Highest climb at the wall, mm. */
export function climb(p: Inputs, steps: number): number {
  const each = waves(p, steps);
  let high = 0;
  for (let i = 0; i <= 120 * SECONDS; i++) high = Math.max(high, Math.abs(each.reduce((sum, f) => sum + f(i / 120), 0)));
  return 1000 * high;
}
export const walk = (p: Inputs): number[] => STEPS.map((steps) => climb(p, steps));
