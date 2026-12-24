import { expect, test } from "@playwright/test";
import { person, type Person } from "./helpers";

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
    await expect(model).toContainText("21° → 25° preview");
    await model.getByRole("button", { name: /Run and save/ }).click();
    await expect(page).toHaveURL(/\/c\/68\/results\?run=/);
    const card = page.locator("[id^=run-]").first();
    await expect(card).toContainText("Model run · radius mm 42 · computed here, not measured");
    await expect(card).toContainText("Mean 21 → 25 ° over 3 paired trials");
    await expect(page.getByRole("region", { name: "Simulations ranking" })).toBeVisible();
  });

  test("a second maker gets the same score from a fresh run", async () => {
    const page = ravi.page;
    await page.goto("/c/68/test");
    await page.getByRole("region", { name: "Model" }).getByRole("slider").fill("42");
    await page.getByRole("button", { name: /Run and save/ }).click();
    await expect(page).toHaveURL(/results\?run=/);
    await expect(page.getByText("Mean 21 → 25 °")).toHaveCount(2);
  });

  test("challenges without a reviewed model offer no Run", async ({ page }) => {
    await page.goto("/c/1/test");
    await expect(page.getByRole("heading", { name: "Water escaped (g)" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Model" })).toHaveCount(0);
  });

  test("the flight test scores on the median and counts wins", async () => {
    const page = asha.page;
    await page.goto("/c/70");
    await expect(page.getByRole("heading", { name: "One sheet, longest flight" })).toBeVisible();
    await expect(page.getByText("At least 5 paired trials, scored on the median")).toBeVisible();
    await page.goto("/c/70/test");
    await page.getByRole("button", { name: /Add a trial/ }).click();
    await page.getByRole("button", { name: /Add a trial/ }).click();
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
});
