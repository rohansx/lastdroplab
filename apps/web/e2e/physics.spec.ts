import { expect, test } from "@playwright/test";
import { simulate, type Inputs } from "../features/lab3d/physics";
import { FLOORS, TURNS, gap } from "../features/workbench/chair";
import { bottle, door } from "../features/workbench/home";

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
