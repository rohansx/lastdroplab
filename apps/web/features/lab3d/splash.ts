/**
 * What 900 simulated drops said about bowl width. Made by engine/drop-sweep.mjs, which runs the same water as the page:
 * 5 widths x 6 water depths x 2 ball sizes x 5 landing spots x 3 grid sizes. Mean splash height in mm; one row per grid.
 * All three grids agree that wider splashes less. They do not agree on the height itself, nor on water depth, so neither is claimed.
 */
export const WIDTHS = [40, 70, 100, 130, 160];
export const DROPS_EACH = 180;
const GRIDS = [[55.3, 47.6, 43.0, 38.6, 35.4], [61.0, 34.8, 26.3, 22.9, 21.4], [37.5, 28.4, 23.8, 20.6, 19.0]];      // 4, 5 and 6 mm

/** Change in splash against the usual width, in percent, from the grid that says least to the one that says most. */
export function against(width: number, usual: number): [number, number] {
  const a = WIDTHS.indexOf(width), b = WIDTHS.indexOf(usual);
  const all = GRIDS.map((g) => Math.round((g[a] / g[b] - 1) * 100)).sort((m, n) => Math.abs(m) - Math.abs(n));
  return [all[0], all[all.length - 1]];
}

/** The share of a flat stream that turns back when it meets a surface at this angle. Textbook momentum balance, no friction. */
export const back = (degrees: number): number => (1 - Math.cos((degrees * Math.PI) / 180)) / 2;
