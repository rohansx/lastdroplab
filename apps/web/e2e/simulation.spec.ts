import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { person } from "./helpers";

test("a maker sees the cost, starts a simulation and lands on a result that names its engines", async ({ browser }) => {
  const scratch = process.env.LDL_E2E_DIR!;
  const engine = join(scratch, "engine.py");   // a stand-in: the real engines have their own tests in engine/
  writeFileSync(engine, `import json, sys
water = json.load(sys.stdin)['template'] == 'tanker/1'
print(json.dumps(dict(pairs=[[8.281, 3.31], [10.352, 5.38], [12.424, 7.45]], detail="Stand-in for Rapier and MuJoCo.",
    replay=dict(case="50 mm wheel", frame_ms=25, frames=[[[100 + n % 9] * 11 if water else [n, 25 + n % 9, -n / 20] for n in range(100)]] * 2))))`);
  const python = join(process.cwd(), "../../.venv/bin/python");
  const worker = spawn(python, ["-m", "lab.worker"], {
    cwd: "../api", stdio: "ignore",
    env: { ...process.env, DATABASE_URL: `sqlite:///${join(scratch, "e2e.db")}`, LDL_COMPUTE_PROVIDER: "", LDL_ENGINE: `${python} ${engine}` },
  });
  try {
    const maker = await person(browser, "roller");
    await maker.page.goto("/c/74/test");
    const panel = maker.page.getByRole("region", { name: "Model" });
    await expect(panel).toContainText("Simulation · not measured");
    await expect(panel).toContainText("Rapier and MuJoCo");
    await expect(panel).toContainText("It leaves out speed");
    await panel.getByRole("button", { name: /Simulate this/ }).click();
    await expect(panel).toContainText("at most $0.0044");
    await panel.getByRole("button", { name: /Start simulation/ }).click();
    await expect(maker.page).toHaveURL(/\/c\/74\/results\?run=/, { timeout: 30_000 });
    const ranking = maker.page.getByRole("region", { name: "Simulations ranking" });
    await expect(ranking).toContainText("computed here, not measured");
    await ranking.getByText("Raw trials and notes").click();
    await expect(ranking).toContainText("Stand-in for Rapier and MuJoCo.");
    const replay = ranking.getByRole("group", { name: "Simulation replay" });   // a fresh result opens on its motion
    await expect(replay).toContainText("A simulation, not a film of a real test.");
    await expect(replay.getByRole("img")).toHaveCount(2);
    const slider = replay.getByRole("slider");
    await expect(slider).not.toHaveValue("0");
    await replay.getByRole("button", { name: "Pause" }).click();
    await slider.fill("40");
    await expect(slider).toHaveValue("40");
    await expect(maker.page.getByText("computed, not measured. Build it")).toBeVisible();
    await expect(ranking.getByRole("button", { name: /beat it/ })).toBeVisible();
    // The same question again is answered from file at once.
    await maker.page.goto("/c/74/test");
    await maker.page.getByRole("button", { name: /Simulate this/ }).click();
    await expect(maker.page).toHaveURL(/\/c\/74\/results\?run=/);
    // Water plays back as a surface in every compartment, not as a wheel.
    await maker.page.goto("/c/57/test");
    await expect(panel).toContainText("Worked out twice, with Salva and wave theory.");
    await panel.getByRole("button", { name: /Simulate this/ }).click();
    await panel.getByRole("button", { name: /Start simulation/ }).click();
    await expect(maker.page).toHaveURL(/\/c\/57\/results\?run=/, { timeout: 30_000 });
    await expect(replay).toContainText("as Salva computed it");
    await expect(replay.getByRole("img", { name: /This design · dividers 2/ }).locator("g")).toHaveCount(3);
    await expect(replay.getByRole("img", { name: /Baseline · dividers 0/ }).locator("g")).toHaveCount(1);
    await maker.context.close();
  } finally {
    worker.kill();
  }
});

test("the optimiser finds a turn that steadies the chair on every floor, and the server agrees", async ({ browser }) => {
  const maker = await person(browser, "sitter");
  await maker.page.goto("/c/71/test");
  const panel = maker.page.getByRole("region", { name: "Model" });
  await expect(panel.getByRole("img", { name: /rocks/ })).not.toHaveCount(0);
  await panel.getByRole("button", { name: "Find the best settings" }).click();
  await expect(panel).toContainText(/Tried \d{3} settings/);
  await expect(panel.getByRole("img", { name: /steady/ })).toHaveCount(3);
  const promised = (await panel.locator(".big").innerText()).match(/→ ([\d.]+)/)![1];
  await panel.getByRole("button", { name: /Run and save/ }).click();
  await expect(maker.page).toHaveURL(/\/c\/71\/results\?run=/);
  await expect(maker.page.getByRole("region", { name: "Simulations ranking" })).toContainText(`→ ${promised} mm`);
  await maker.context.close();
});

test("a thick cup is worse cold and better warmed, the optimiser sees it, and the server agrees", async ({ browser }) => {
  const maker = await person(browser, "sipper");
  await maker.page.goto("/c/80/test");
  const panel = maker.page.getByRole("region", { name: "Model" });
  await maker.page.getByRole("link", { name: /Record your readings/ }).click();   // a real tester gets past the model in one tap
  await expect(maker.page.getByRole("heading", { name: "Or record your own physical test" })).toBeInViewport();
  const mean = async () => Number((await panel.locator(".big").innerText()).match(/→ ([\d.]+)/)![1]);
  const set = async (wall: string, warm: string) => {
    await panel.getByLabel(/Width inside/).fill("80");
    await panel.getByLabel(/Wall thickness/).fill(wall);
    await panel.getByLabel(/Warm the cup/).fill(warm);
    return mean();
  };
  expect(await set("8", "0")).toBeLessThan(await set("1", "0"));
  expect(await set("8", "50")).toBeGreaterThan(await set("1", "50"));
  await set("4", "0");      // changing one slider at a time from here would miss the best cup
  await panel.getByRole("button", { name: "Find the best settings" }).click();
  await expect(panel.getByLabel(/Width inside/)).toHaveValue("50");
  await expect(panel.getByLabel(/Wall thickness/)).toHaveValue("8");
  await expect(panel.getByLabel(/Warm the cup/)).toHaveValue("50");
  const promised = await mean();
  await panel.getByRole("button", { name: /Run and save/ }).click();
  await expect(maker.page.getByRole("region", { name: "Simulations ranking" })).toContainText(`→ ${promised} min`);
  await maker.context.close();
});

test("the optimiser shapes a bowl that catches water gently, and the server agrees", async ({ browser }) => {
  const maker = await person(browser, "potter");
  await maker.page.goto("/c/5/test");
  const panel = maker.page.getByRole("region", { name: "Model" });
  const front = panel.getByLabel(/Slope at the front/), back = panel.getByLabel(/Slope at the back/);
  await front.fill("0");
  await back.fill("0");
  await expect(panel.getByRole("img", { name: /Weak stream lands at 75°/ })).toBeVisible();
  await expect(panel.getByText("too steep")).toHaveCount(3);
  for (const start of ["0", "70"]) {    // the same best shape from either end; 35° and 70° is the best of all 225
    await front.fill(start);
    await back.fill(start);
    await panel.getByRole("button", { name: "Find the best settings" }).click();
    await expect(front).toHaveValue("35");
    await expect(back).toHaveValue("70");
  }
  await expect(panel.getByText("All three land gently.")).toBeVisible();
  const promised = (await panel.locator(".big").innerText()).match(/→ ([\d.]+)/)![1];
  await panel.getByRole("button", { name: /Run and save/ }).click();
  await expect(maker.page.getByRole("region", { name: "Simulations ranking" })).toContainText(`→ ${promised}`);
  await maker.context.close();
});
