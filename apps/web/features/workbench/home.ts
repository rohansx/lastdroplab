/** Copies of _bottle and _door in apps/api/lab/templates.py, for the live preview only. The saved score is always the server's. */
type Inputs = Record<string, number>;

const G = 9.81, rad = (deg: number): number => (deg * Math.PI) / 180;
export const SLOPES = [2, 4, 6], LEANS = [1, 2, 3];                                   // degrees
export const BOTTLE = { mass: 0.3, r: 0.035, d: 0.022 };                             // kg and m; d is how far off centre the coins sit
export const DOOR = { mass: 20, wide: 0.8 };

/** Furthest the bottle rolls in two seconds, cm, on each slope. */
export function bottle(p: Inputs): number[] {
  const { mass, r, d } = BOTTLE, m = p.weight_g / 1000, step = 0.002;
  return SLOPES.map((deg) => {
    const gain = (a: number, w: number): number => {
      const push = (mass + m) * G * r * Math.sin(rad(deg)) - m * G * d * Math.sin(a + rad(deg));
      return (push - m * r * d * Math.sin(a) * w * w) / (2 * mass * r * r + m * (r * r + d * d - 2 * r * d * Math.cos(a)));
    };
    let a = 0, w = 0, far = 0;
    for (let n = 0; n < Math.round(2 / step); n++) {
      const am = a + (w * step) / 2, wm = w + (gain(a, w) * step) / 2;
      a += wm * step;
      w += gain(am, wm) * step;
      far = Math.max(far, a);
    }
    return 100 * r * far;
  });
}

/** Speed of the door's free edge as it shuts, cm/s, at each lean of the hinges. */
export function door(p: Inputs): number[] {
  return LEANS.map((lean) => 100 * Math.sqrt(3 * G * DOOR.wide * Math.sin(rad(lean)) * (1 - Math.cos(rad(p.open_deg)))));
}
