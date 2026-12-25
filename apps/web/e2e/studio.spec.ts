import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { evidence, person, reviewer, type Person, unfold } from "./helpers";

test.describe.configure({ mode: "serial" });

test.describe("studio: model, flight protocol, fork", () => {
  let asha: Person, ravi: Person;
  test.beforeAll(async ({ browser }) => {
    [asha, ravi] = [await person(browser, "asha"), await person(browser, "ravi")];
  });
  test.afterAll(async () => {
    await Promise.all([asha, ravi].map((p) => p.context.close()));
  });

  test("the cup model previews in the browser and is scored on the server", async () => {
    const page = asha.page;
    await page.goto("/c/68/test");
    const model = page.getByRole("region", { name: "Model" });
    await expect(model).toContainText("Model · not measured");
    await model.getByRole("slider").fill("42");
    await expect(model).toContainText("21° → 25° usual");
    await model.getByRole("button", { name: /Save my result/ }).click();
    await expect(page).toHaveURL(/\/c\/68\/results\?run=/);
    const card = page.locator("[id^=run-]").first();
    await expect(card).toContainText("Model run · radius 42 mm · computed here, not measured");
    await expect(card).toContainText("Mean 21 → 25 ° over 3 paired trials");
    await expect(page.getByRole("region", { name: "Simulations ranking" })).toBeVisible();
  });

  // Volumes in mm3: a cylinder; a rounded square less its axle hole; half the length times the height, for a cosine bump.
  for (const { challenge, slide, file, volume: known, code } of [
    { challenge: 68, slide: "42", file: "test-block-r42mm", volume: Math.PI * 42 ** 2 * 150, code: "cylinder(h = 150, r = 42, $fn = 128);" },
    { challenge: 74, slide: "12", file: "square-wheel-corner-12mm", volume: 15 * (50 ** 2 - (4 - Math.PI) * 12 ** 2 - Math.PI * 2.1 ** 2), code: "square(26, center = true)" },
    { challenge: 74, slide: "0", file: "square-wheel-corner-0mm", volume: 15 * (50 ** 2 - Math.PI * 2.1 ** 2), code: "square(50, center = true)" },
    { challenge: 14, slide: "240", file: "speed-bump-240mm", volume: (80 * 240 * 10) / 2, code: "width = 240;" },
  ]) test(`${file} downloads as a closed solid of the right size, to print or to edit`, async () => {
    const page = asha.page;
    await page.goto(`/c/${challenge}/test`);
    const model = page.getByRole("region", { name: "Model" });
    await model.getByRole("slider").fill(slide);
    await model.getByText("Build it and test it for real").click();
    const save = async (name: RegExp) => {
      const [saved] = await Promise.all([page.waitForEvent("download"), model.getByRole("button", { name }).click()]);
      return { name: saved.suggestedFilename(), data: readFileSync(await saved.path()) };
    };
    const { name, data } = await save(/STL/);
    expect(name).toBe(`${file}.stl`);
    const count = data.readUInt32LE(80);
    expect(data.length).toBe(84 + 50 * count);
    const corners = Array.from({ length: count }, (_, n) =>
      [0, 1, 2].map((c) => [0, 1, 2].map((i) => data.readFloatLE(84 + 50 * n + 12 + 12 * c + 4 * i))));
    // Closed: every edge is used once in each direction. Volume: positive only when all faces point outwards.
    const edges = new Map<string, number>();
    for (const t of corners) for (const i of [0, 1, 2]) {
      const [a, b] = [t[i].join(), t[(i + 1) % 3].join()];
      edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
    }
    for (const [edge, uses] of edges) expect([uses, edges.get(edge.split("|").reverse().join("|"))]).toEqual([1, 1]);
    const volume = corners.reduce((sum, [a, b, c]) => sum + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0])
      + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
    expect(Math.abs(volume / known - 1)).toBeLessThan(0.001);
    expect((await save(/OpenSCAD/)).data.toString()).toContain(code);
  });

  test("a second maker gets the same score from a fresh run", async () => {
    const page = ravi.page;
    await page.goto("/c/68/test");
    await page.getByRole("region", { name: "Model" }).getByRole("slider").fill("42");
    await page.getByRole("button", { name: /Save my result/ }).click();
    await expect(page).toHaveURL(/results\?run=/);
    await expect(page.getByText("Mean 21 → 25 °")).toHaveCount(2);
  });

  test("challenges without a reviewed model offer no Run", async ({ page }) => {
    await page.goto("/c/1/test");
    await expect(page.getByText("Write down the number: water escaped (g).")).toBeVisible();
    await expect(page.getByRole("region", { name: "Model" })).toHaveCount(0);
  });

  test("the flight test scores on the median and counts wins", async () => {
    const page = asha.page;
    await page.goto("/c/70");
    await expect(page.getByRole("heading", { name: "One sheet, longest flight" })).toBeVisible();
    await expect(page.getByText("At least 5 paired trials, scored on the median")).toBeVisible();
    await page.goto("/c/70/test");
    await page.getByRole("button", { name: /Add another try/ }).click();
    await page.getByRole("button", { name: /Add another try/ }).click();
    const flights = [[4.8, 5.3], [5.0, 5.4], [5.2, 4.7], [4.9, 5.6], [5.1, 5.1]];
    for (const [i, [b, v]] of flights.entries()) {
      await page.getByLabel(`Trial ${i + 1} baseline`).fill(String(b));
      await page.getByLabel(`Trial ${i + 1} your design`).fill(String(v));
    }
    await expect(page.getByText("Median 5 → 5.3, m.")).toContainText("won 3 of 5 pairs");
  });

  test("a fork is a private draft that names its parent", async ({ page: guest }) => {
    const page = ravi.page;
    await page.goto("/c/70");
    await page.getByRole("button", { name: /Fork this brief/ }).click();
    await expect(page).toHaveURL(/\/submit\?draft=/);
    await expect(page.getByLabel(/title/i).first()).toHaveValue("One sheet, longest flight · fork");
    const id = new URL(page.url()).searchParams.get("draft");
    await page.goto(`/c/${id}`);
    await expect(page.getByText("Draft, visible only to you.")).toBeVisible();
    await expect(page.getByRole("link", { name: "One sheet, longest flight" })).toHaveAttribute("href", "/c/70");
    await guest.goto(`/c/${id}`);
    await expect(guest.getByRole("heading", { name: "This challenge is not available" })).toBeVisible();
  });

  test("a drawing on a draft is adjustable, saved and redrawn the same, and figures never share patterns", async () => {
    const page = asha.page;
    await page.goto("/submit");
    await page.getByLabel("Title").fill("Swing a key on a string");
    await page.getByLabel("What goes wrong?").fill("Does a longer string swing slower?");
    await page.getByLabel("Drawing (optional)").selectOption({ label: "Pendulum" });
    await page.getByLabel(/Release angle/).fill("40");
    const drawing = page.locator('svg[data-template="pendulum"]');
    await expect(drawing).toHaveAttribute("aria-label", /held 40 degrees/);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(/draft=/);
    const shape = () => drawing.evaluate((svg) => [svg.querySelector("feTurbulence")!.getAttribute("seed"),
      ...[...svg.querySelectorAll("g path, g circle")].map((n) => n.getAttribute("d") ?? n.getAttribute("cx"))].join("|"));
    const before = await shape();
    await page.reload();
    await expect(drawing).toHaveAttribute("aria-label", /held 40 degrees/);
    expect(await shape()).toBe(before);

    await page.goto("/");
    await expect(page.locator("#board svg.sketch-svg").first()).toBeVisible();
    const ids = await page.locator("svg.sketch-svg [id]").evaluateAll((nodes) => nodes.map((n) => n.id));
    expect(ids.length).toBeGreaterThan(8);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("a beginner starts from a fair test, and a second account forks the published plan", async ({ browser }) => {
    const page = asha.page;
    await page.goto("/submit");
    await page.getByLabel("Title").fill("Longest gliding envelope");
    await page.getByLabel("What goes wrong?").fill("Envelopes tumble. Can a fold make one glide?");
    await page.getByRole("button", { name: "How far does it go?" }).click();
    await expect(page.getByLabel(/What should be measured/)).toHaveValue("Distance (m)");
    await expect(page.getByText("Start from a fair test.")).toHaveCount(0);   // never overwrites what is there
    await page.getByText("Plan details (optional)").click();
    await page.getByLabel("Keep fixed").fill("One envelope, no tape");
    await page.getByRole("button", { name: /Submit for review/ }).click();
    await expect(page).toHaveURL(/\/c\//);
    const url = new URL(page.url()).pathname;

    const editor = await reviewer(browser);
    await editor.page.goto("/review");
    const card = editor.page.locator(".desk-card").filter({ hasText: "Longest gliding envelope" });
    await card.getByText("The creator’s plan").click();
    await expect(card.getByText("One envelope, no tape")).toBeVisible();
    await card.getByLabel("Better is").selectOption("higher");
    await card.getByLabel("Score on").selectOption("median");
    await card.getByRole("button", { name: "Publish" }).click();
    await expect(card).toHaveCount(0);
    await editor.context.close();

    const other = ravi.page;
    await other.goto(url);
    await other.getByRole("button", { name: /Fork this brief/ }).click();
    await expect(other).toHaveURL(/draft=/);
    await other.getByText("Plan details (optional)").click();
    await expect(other.getByLabel("Keep fixed")).toHaveValue("One envelope, no tape");

    await other.goto(url + "/test");
    await expect(other.getByText("One envelope, no tape")).toBeVisible();
    await unfold(other, /More about this test/);
    await other.getByLabel("Failed attempts").fill("2");
    await other.getByLabel(/Test conditions/).fill("Hand launch, still air");
    for (const [i, [b, v]] of [[3, 4], [3, 5], [4, 5]].entries()) {
      await other.getByLabel(`Trial ${i + 1} baseline`).fill(String(b));
      await other.getByLabel(`Trial ${i + 1} your design`).fill(String(v));
    }
    await other.getByLabel("Notes").fill("Hallway.");
    await other.locator('input[type="file"]').setInputFiles(evidence);
    await other.getByRole("button", { name: /Post result/ }).click();
    await expect(other.getByText(/Median 3 → 5 m over 3 paired trials/)).toBeVisible();
    await expect(other.getByText(/2 failed attempts/)).toBeVisible();
    await expect(other.getByText("Conditions: Hand launch, still air")).toBeVisible();
  });

  test("one sentence becomes an editable test, and a prediction is honestly refused", async () => {
    const page = asha.page;
    await page.goto("/submit");
    const planner = page.getByRole("region", { name: "Planner" });
    await planner.getByLabel("What do you want to find out?").fill("Predict how far my new fold will glide");
    await planner.getByRole("button", { name: "Draft a test for me" }).click();
    await expect(planner.getByText(/cannot predict the answer/)).toBeVisible();
    await expect(planner.getByText("Check these guesses.")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Predict how far my new fold will glide");
    await expect(page.getByLabel(/What should be measured/)).toHaveValue("Distance (m)");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved. Only you can see it.")).toBeVisible();

    await page.goto("/submit");
    await planner.getByLabel("What do you want to find out?").fill("When does the untippable cup slide?");
    await planner.getByRole("button", { name: "Draft a test for me" }).click();
    await expect(planner.getByText("This needs a little more from you.")).toBeVisible();
    await expect(planner.getByText("Matched to a reviewed test")).toHaveCount(0);
    await expect(planner.getByRole("link", { name: /The untippable cup/ })).toHaveAttribute("href", "/c/68/test");
  });
});
