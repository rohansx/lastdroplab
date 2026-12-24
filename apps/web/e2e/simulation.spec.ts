import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { person } from "./helpers";

test("a maker sees the cost, starts a simulation and lands on a result that names its engines", async ({ browser }) => {
  const scratch = process.env.LDL_E2E_DIR!;
  const engine = join(scratch, "engine.py");   // a stand-in: the real engines have their own tests in engine/
  writeFileSync(engine, `import json, sys
json.load(sys.stdin)
print(json.dumps(dict(pairs=[[8.281, 3.31], [10.352, 5.38], [12.424, 7.45]], detail="Stand-in for Rapier and MuJoCo.")))`);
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
    // The same question again is answered from file at once.
    await maker.page.goto("/c/74/test");
    await maker.page.getByRole("button", { name: /Simulate this/ }).click();
    await expect(maker.page).toHaveURL(/\/c\/74\/results\?run=/);
    await maker.context.close();
  } finally {
    worker.kill();
  }
});
