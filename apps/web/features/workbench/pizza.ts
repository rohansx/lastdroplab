/** A copy of _droop and _pizza in apps/api/lab/templates.py, for the live preview and the picture. The saved score is always the server's. */
type Inputs = Record<string, number>;
export const SLICE = { long: 0.18, wide: 0.12, thick: 0.005 }, DOUGHS = [2000, 4000, 8000];

/** Slope in radians at even steps from the crust to the tip, for a slice held level by its crust. `dough` is its weight over its stiffness. */
export function droop(curl: number, dough: number, n = 180): number[] {
  const { long, wide, thick } = SLICE, half = (curl * Math.PI) / 360, step = long / n;
  const stiff = (z: number): number => {
    const a = half * z;
    if (a < 1e-3) return 1;
    return 1 + (12 * ((wide * z) / (2 * a)) ** 2 * (0.5 + Math.sin(2 * a) / (4 * a) - (Math.sin(a) / a) ** 2)) / thick ** 2;
  };
  const bend = (moment: number, z: number): number => (dough * moment) / (z * stiff(z));
  let low = 0, high = Math.PI / 2, slopes: number[] = [];
  for (let k = 0; k < 40; k++) {
    let slope = (low + high) / 2, moment = 0;
    slopes = [slope];
    for (let i = 0; i < n; i++) {
      const z = i / n, zm = (i + 0.5) / n;
      const ms = slope - (i ? (bend(moment, z) * step) / 2 : 0), mm = moment + (((long * z * z) / 2) * Math.cos(slope) * step) / 2;
      slope -= bend(mm, zm) * step;
      moment += ((long * zm * zm) / 2) * Math.cos(ms) * step;
      slopes.push(slope);
    }
    if (slope > 0) high = slopes[0];
    else low = slopes[0];
  }
  return slopes.reverse();
}

/** How far the tip hangs below the crust, mm. */
export const sag = (slopes: number[]): number =>
  (1000 * SLICE.long * slopes.slice(1).reduce((sum, b, i) => sum + Math.sin((slopes[i] + b) / 2), 0)) / (slopes.length - 1);
export const pizza = (p: Inputs): number[] => DOUGHS.map((dough) => sag(droop(p.curl_deg, dough)));
