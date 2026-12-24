/** Cooling chai, for the live preview and its drawing. A copy of _cooling in apps/api/lab/templates.py, where it is explained. */

export const ROOMS = [15, 25, 35], DRINK = 60;
const K = 273.15;
const vapour = (t: number) => (610.94 * Math.exp((17.625 * t) / (t + 243.04)) * 0.018015) / (8.314 * (t + K));

/** Depth of 200 ml in a straight cup, in mm. */
export const depth = (mouth: number): number => 200e3 / (Math.PI * (mouth / 2) ** 2);

/** The tea's temperature as [minutes, °C], from pouring until it reaches 60 °C. */
export function curve(p: Record<string, number>, room: number, step = 5): [number, number][] {
  const r = p.mouth_mm / 2000, w = p.wall_mm / 1000;
  const top = Math.PI * r * r, deep = 200e-6 / top, side = 2 * Math.PI * (r + w) * deep;
  const clay = Math.PI * ((r + w) ** 2 - r * r) * deep + Math.PI * (r + w) ** 2 * w;
  const tea = 200e-6 * 970 * 4190, all = tea + clay * 2300 * 850;
  let t = (90 * tea + (room + p.warm_c) * (all - tea)) / all, seconds = 0;
  const points: [number, number][] = [[0, t]];
  while (t > DRINK) {
    const gap = t - room, glow = 0.9 * 5.67e-8 * ((t + K) ** 4 - (room + K) ** 4);
    const offSide = 1.42 * (gap / deep) ** 0.25, offTop = 1.32 * (gap / (2 * r)) ** 0.25;
    const steam = (offTop / (1.1 * 1007 * 0.85 ** (2 / 3))) * (vapour(t) - 0.5 * vapour(room)) * 2.36e6;
    const drop = ((side * (offSide * gap + glow) + top * (offTop * gap + glow + steam)) * step) / all;
    seconds += step * Math.min(1, (t - DRINK) / drop);
    t = Math.max(DRINK, t - drop);
    points.push([seconds / 60, t]);
  }
  return points;
}

export const cooling = (p: Record<string, number>): number[] => ROOMS.map((room) => curve(p, room).at(-1)![0]);
