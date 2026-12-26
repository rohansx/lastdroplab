import { expect, test, type Page } from "@playwright/test";
import { person } from "./helpers";

const reading = async (page: Page) => Number(await page.locator(".answer").getAttribute("data-reading"));

test("a visitor opens a challenge and the 3D engine is already running, with the answer in plain words", async ({ page }) => {
  test.slow();          // every engine, one after another
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  // The number shown is the engine's own, and it matches the answer worked out by hand.
  for (const [id, idea, want, words] of [
    ["14", "Long and gentle", 10, "Gentler: 7."], ["74", "Almost round", 4.6, "Smoother:"],
    ["68", "Wide base", 26.6, "Steadier:"], ["71", "Turn it a lot", 0.25, "Steadier: 3.8 mm less rocking."],
    ["25", "A narrow glass", 6.5, "Calmer: 4.7 mm less slosh up the side."],
    ["38", "A gentle curl", 59.1, "Stiffer: 57 mm less droop."],
    ["17", "Push them together", 0, "Safer: 8 fewer bottles knocked over."],
    ["50", "A tall stack of coins", 3.2, "Stays closer: 65."], ["42", "Leave it half open", 49.1, "Slower: 41.6 cm/s less speed at the edge."],
  ] as const) {
    await page.goto(`/c/${id}/test`);
    await expect(page.locator(".answer")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".stage canvas")).toBeVisible();
    await page.getByRole("button", { name: idea }).click();
    await expect(page.locator(".answer")).toContainText(words, { timeout: 20_000 });
    await expect.poll(async () => Math.abs((await reading(page)) - want), { timeout: 20_000 }).toBeLessThan(0.5);   // the last answer stays up while the engine works
  }
  expect(problems).toEqual([]);
});

test("a wish in plain words moves the settings and the engine runs them", async ({ browser }) => {
  const maker = await person(browser, "wisher");
  await maker.page.route("**/api/v1/starters", (route) => route.fulfill({ json: { ai: true, items: [] } }));
  await maker.page.route("**/api/v1/challenges/14/tune", (route) => {
    expect(route.request().postDataJSON()).toEqual({ wish: "gentle for grandma" });
    return route.fulfill({ json: { params: { width_mm: 300 }, why: "A long bump lifts the wheel slowly.", source: "test" } });
  });
  await maker.page.goto("/c/14/test");
  await maker.page.getByLabel("Tell Claude what you want").fill("gentle for grandma");
  await maker.page.getByRole("button", { name: /Try it/ }).click();
  await expect(maker.page.getByText("A long bump lifts the wheel slowly.")).toBeVisible();
  await expect(maker.page.getByRole("slider")).toHaveValue("300");
  await expect(maker.page.locator(".answer")).toContainText("Gentler", { timeout: 20_000 });
  await maker.context.close();
});

test("the idea buttons stay where they are while the page finishes loading", async ({ page }) => {
  let answer = () => {};
  const asked = new Promise<void>((go) => { answer = go; });
  await page.route("**/api/v1/starters", async (route) => { await asked; await route.fulfill({ json: { ai: true, items: [] } }); });
  await page.goto("/c/38/test");
  const idea = page.getByRole("button", { name: "A gentle curl" });
  await expect(page.locator(".answer")).toBeVisible({ timeout: 30_000 });
  const before = await idea.boundingBox();
  const answered = page.waitForResponse("**/api/v1/starters");
  answer();
  await answered;
  await page.waitForTimeout(300);
  expect((await idea.boundingBox())!.y).toBeCloseTo(before!.y, 0);
});

test("a challenge without an engine says so and shows how to test it at home", async ({ page }) => {
  await page.goto("/c/26/test");
  await expect(page.getByText("Do it the usual way.")).toBeVisible();
  await expect(page.getByLabel("Trial 1 baseline")).toHaveValue("");          // the example is never put into the form
  await page.getByText("Show me a filled-in example").click();
  await expect(page.getByText("Made-up numbers")).toBeVisible();
  await page.getByRole("link", { name: "the speed bump" }).click();
  await expect(page.locator(".answer")).toBeVisible({ timeout: 30_000 });
});

test("screens for review", async ({ page }) => {
  test.skip(!process.env.SHOTS);
  test.setTimeout(120_000);
  for (const [id, wide] of [["14", 1280], ["74", 1280], ["68", 1280], ["71", 1280], ["26", 1280], ["80", 1280], ["57", 1280], ["25", 1280], ["38", 1280], ["17", 1280], ["50", 1280], ["42", 1280], ["25", 375], ["38", 375], ["17", 375], ["50", 375], ["42", 375], ["14", 375], ["71", 375]] as const) {
    await page.route("**/api/v1/starters", (route) => route.fulfill({ json: { ai: true, items: [] } }));
    await page.setViewportSize({ width: wide, height: 900 });
    await page.goto(`/c/${id}/test`);
    if (!["26", "80", "57"].includes(id)) await expect(page.locator(".answer")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `shots/${id}-${wide}.png`, fullPage: true });
  }
});
