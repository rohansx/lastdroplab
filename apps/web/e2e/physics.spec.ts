import { expect, test } from "@playwright/test";
import { simulate, type Inputs } from "../features/lab3d/physics";
import { FLOORS, TURNS, gap } from "../features/workbench/chair";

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

test("the browser engine rocks a chair by the gap under its free foot", async () => {
  for (const turn of [0, 20, 45, 70]) {
    await check("wobbly-chair/1", Object.fromEntries(TURNS.map((t) => [t, turn])), FLOORS.map((f) => Math.abs(gap(f, turn))));
  }
});
