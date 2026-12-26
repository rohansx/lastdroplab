import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { simulate, type Inputs } from "../features/lab3d/physics";
import { FLOORS, TURNS, gap } from "../features/workbench/chair";
import { bottle, door, fallen } from "../features/workbench/home";
import { SLICE, droop, pizza, sag } from "../features/workbench/pizza";
import { walk } from "../features/workbench/walk";

// The browser's engine against answers worked out another way. No page is opened. 2% or 0.2 mm, as on the server.
async function check(template: string, params: Inputs, known: number[], slack = 0.2) {
  for (const [which, want] of known.entries()) {
    const { value, frames } = await simulate(template, params, which);
    expect(Math.abs(value - want), `${template} ${JSON.stringify(params)} case ${which}: got ${value}, known ${want}`)
      .toBeLessThanOrEqual(Math.max(slack, 0.02 * want));
    expect(frames.length).toBeGreaterThan(60);
    expect(frames.flat().every(Number.isFinite)).toBe(true);
  }
}

test("the browser engine lifts a square wheel by the geometric amount", async () => {
  for (const corner_mm of [0, 5, 10, 14]) {
    await check("square-wheel/1", { corner_mm }, [40, 50, 60].map((side) => (side / 2 - corner_mm) * (Math.SQRT2 - 1)));
  }
});

test("the browser engine throws a fast wheel off a short bump as energy conservation says", async () => {
  await check("speed-bump/1", { width_mm: 120 }, [10, 12.472, 17.775]);    // from _speed_bump in apps/api/lab/templates.py
  await check("speed-bump/1", { width_mm: 150 }, [10, 10.713, 13.798]);
  await check("speed-bump/1", { width_mm: 300 }, [10, 10, 10]);
});

test("the browser engine tips or slides a cup at the known angle", async () => {
  for (const radius_mm of [20, 30, 42, 50]) {
    await check("cup-tilt/1", { radius_mm }, [0.35, 0.5, 0.65].map((mu) => (Math.atan(Math.min(mu, radius_mm / 75)) * 180) / Math.PI), 0.5);
  }
});

// Known answers from _bottle and _door in apps/api/lab/templates.py, which also pin the browser's copies in workbench/home.ts.
test("the browser engine rolls a weighted bottle as its energy equation says", async () => {
  for (const [weight_g, known] of [[0, [34.24, 68.43, 102.54]], [20, [14.64, 58.11, 95.33]], [60, [2.17, 5.27, 71.55]], [90, [1.47, 3.16, 5.93]]] as const) {
    bottle({ weight_g }).forEach((v, i) => expect(v).toBeCloseTo(known[i], 1));
    await check("bottle-roll/1", { weight_g }, [...known]);
  }
});

test("the browser engine shuts a crooked door at the speed energy conservation gives", async () => {
  for (const [open_deg, known] of [[90, [64.1, 90.65, 111.0]], [45, [34.69, 49.06, 60.08]], [30, [23.46, 33.18, 40.63]]] as const) {
    door({ open_deg }).forEach((v, i) => expect(v).toBeCloseTo(known[i], 1));
    await check("door-slam/1", { open_deg }, [...known]);
  }
});

test("the browser engine rocks a chair by the gap under its free foot", async () => {
  for (const turn of [0, 20, 45, 70]) {
    await check("wobbly-chair/1", Object.fromEntries(TURNS.map((t) => [t, turn])), FLOORS.map((f) => Math.abs(gap(f, turn))));
  }
});

test("a slice of pizza droops as the server says, and as the textbook says when it hardly bends", async () => {
  expect(sag(droop(0, 10))).toBeCloseTo((1000 * 10 * SLICE.long ** 4) / 24, 3);       // small droop of a triangle under its own weight
  for (const [curl_deg, known] of [[0, [75.7, 116.1, 145.6]], [40, [31.8, 59.1, 96.1]], [120, [8.3, 16.4, 31.9]]] as const) {
    pizza({ curl_deg }).forEach((v, i) => expect(v).toBeCloseTo(known[i], 0));
    await check("pizza-flop/1", { curl_deg }, [...known]);
  }
});

test("tea in a walking cup climbs as the server says", async () => {
  for (const [mouth_mm, tea_ml, known] of [[80, 200, [2.7, 5.7, 11.2]], [60, 200, [1.9, 3.2, 6.5]], [90, 200, [3.1, 7.5, 16.8]]] as const) {
    walk({ mouth_mm, tea_ml }).forEach((v, i) => expect(Math.abs(v - known[i])).toBeLessThan(0.06));
    await check("chai-walk/1", { mouth_mm, tea_ml }, [...known]);
  }
});

test("a row of bottles falls the same live as in the table, and the server has the same table", async () => {
  const server = readFileSync("../api/lab/templates.py", "utf8");
  for (const depth_mm of [30, 40, 50, 60, 70]) {
    const line = Array.from({ length: 11 }, (_, i) => fallen({ depth_mm, gap_mm: 10 + 20 * i }).join("")).join("");
    expect(server).toContain(`${depth_mm}: "${line}"`);
  }
  for (const [gap_mm, depth_mm] of [[70, 40], [10, 40], [30, 40], [210, 40], [70, 60], [170, 70]]) {
    for (const which of [0, 1, 2]) {
      const { value, others } = await simulate("bottle-row/1", { gap_mm, depth_mm }, which);
      expect(value, `gap ${gap_mm}, depth ${depth_mm}, tap ${which}`).toBe(fallen({ gap_mm, depth_mm })[which]);
      expect(others).toHaveLength(7);
      expect(others!.flat(2).every(Number.isFinite)).toBe(true);
    }
  }
});

const DEPTHS = [30, 40, 50, 60, 70], GAPS = [10, 30, 50, 70, 90, 110, 130, 150, 170, 190, 210];

// Remakes the table in workbench/home.ts: SWEEP=row.json npx playwright test physics -g "every row". Compare with engine/row-check.py.
test("every row of bottles, worked out ahead", async () => {
  test.skip(!process.env.SWEEP);
  test.setTimeout(900_000);
  const out: Record<string, number[]> = {};
  for (const depth_mm of DEPTHS) for (const gap_mm of GAPS) {
    const taps = [];
    for (const which of [0, 1, 2]) taps.push((await simulate("bottle-row/1", { gap_mm, depth_mm }, which)).value);
    out[`${gap_mm},${depth_mm}`] = taps;
  }
  writeFileSync(process.env.SWEEP!, JSON.stringify(out));
});
