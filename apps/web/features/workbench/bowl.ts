/** The splash-free bowl, for the live preview and its drawing. A copy of _bowl in apps/api/lab/templates.py, where it is explained. */

export const HIGH = 250, LONG = 300, SPEEDS = [0.6, 1, 1.3], GENTLE = 30;   // 30° is the published angle; see the research shelf
const DEEPEST = 200, STEP = 0.5;
const deg = (radians: number) => (radians * 180) / Math.PI;

/** Depth of the bowl, in mm, at every half millimetre from the front edge, and its slope just before each. */
export function shape(p: Record<string, number>) {
  const depth = [0], slope = [0];
  for (let i = 0; i < LONG / STEP; i++) {
    const lean = ((p.near_deg + ((p.far_deg - p.near_deg) * (i + 0.5) * STEP) / LONG) * Math.PI) / 180;
    slope.push(depth[i] < DEEPEST ? lean : 0);
    depth.push(Math.min(DEEPEST, depth[i] + Math.tan(lean) * STEP));
  }
  return { depth, slope };
}

/** How far a stream drops by distance x, both in mm. */
export const drop = (speed: number, x: number) => (9810 * x * x) / (2 * (speed * 1000) ** 2);

/** Where each stream first lands, and the angle between it and the surface there. */
export function landings(p: Record<string, number>) {
  const { depth, slope } = shape(p);
  return SPEEDS.map((speed) => {
    const fall = (x: number) => Math.atan((2 * drop(speed, x)) / x);
    const i = depth.findIndex((d, n) => n > 0 && drop(speed, n * STEP) >= HIGH + d);
    if (i < 0) return { x: LONG, y: drop(speed, LONG), angle: 90 - deg(fall(LONG)) };   // reaches the upright back wall
    return { x: i * STEP, y: HIGH + depth[i], angle: deg(Math.abs(fall(i * STEP) - slope[i])) };
  });
}

export const bowl = (p: Record<string, number>): number[] => landings(p).map((hit) => hit.angle);
