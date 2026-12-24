/** The wobbly chair, for the live preview and its drawing. A copy of FLOORS and _wobbly_chair in apps/api/lab/templates.py. */

type Wave = [perTurn: number, mm: number, phase: number];
export const FLOORS: Wave[][] = [
  [[1, 3, 20], [2, 1.2, 33]],
  [[1, 2, 200], [2, 0.9, 315], [3, 0.8, 0]],
  [[1, 1, 90], [2, 0.7, 160], [6, 0.5, 200]],
];
export const TURNS = ["turn_a_deg", "turn_b_deg", "turn_c_deg"];

/** Floor height in mm. `out` is the distance from the middle, where 1 is the circle the feet stand on. */
export const height = (floor: Wave[], deg: number, out = 1): number =>
  floor.reduce((sum, [k, mm, phase]) => sum + mm * out ** k * Math.cos(((k * deg - phase) * Math.PI) / 180), 0);

/** The gap under the free foot. Its sign says which diagonal the chair rocks on. */
export const gap = (floor: Wave[], turn: number): number =>
  [1, -1, 1, -1].reduce((sum, sign, foot) => sum + sign * height(floor, turn + 90 * foot), 0);

export const wobble = (p: Record<string, number>): number[] => FLOORS.map((floor, i) => Math.abs(gap(floor, p[TURNS[i]])));
