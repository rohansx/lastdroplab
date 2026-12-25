import { expect, test } from "@playwright/test";
import { against, back } from "../features/lab3d/splash";
import { drop, stream, tanker } from "../features/lab3d/water";

// The water engine against answers worked out another way. No page is opened.
test("simulated water sloshes as small-wave theory says", () => {
  // From _tanker in apps/api/lab/templates.py, mm: dividers, case, climb.
  for (const [dividers, which, known] of [[0, 0, 10.27], [0, 2, 20.55], [1, 2, 9.92], [2, 2, 6.38], [4, 2, 3.52]]) {
    expect(Math.abs(tanker(dividers, which).value - known), `${dividers} dividers, case ${which}`).toBeLessThan(1.5);
  }
});

test("a simulated stream splits as momentum balance says, within the error the page admits", () => {
  for (const [angle, slack] of [[20, 0.102], [37, 0.102], [45, 0.102], [60, 0.05], [72, 0.05], [90, 0.05]]) {
    expect(Math.abs(stream(angle).value - back(angle)), `${angle}°`).toBeLessThan(slack);
  }
});

test("wider bowls splash less on every grid, and a drop gives the same answer twice", () => {
  for (const width of [100, 130, 160]) expect(Math.max(...against(width, 70))).toBeLessThan(0);
  expect(Math.min(...against(40, 70))).toBeGreaterThan(0);
  const once = drop(0.09, 0.07, 0.004, 0.006);
  expect(once.value).toBeGreaterThan(5);
  expect(once.frames.at(-1)!.every(Number.isFinite)).toBe(true);
  expect(drop(0.09, 0.07, 0.004, 0.006).value).toBe(once.value);
});

test("the toilet question plays without signing in", async ({ page }) => {
  await page.goto("/c/10/test");
  await expect(page.getByRole("img", { name: /your bowl, 160 mm/ })).toBeVisible({ timeout: 40_000 });
  await expect(page.locator(".answer")).toContainText("Smaller splash");
  await page.waitForTimeout(500);                                     // a drawing that sizes itself would have grown by now
  const [box, frame] = await Promise.all([page.getByRole("img", { name: /your bowl/ }).boundingBox(), page.locator(".viewer").boundingBox()]);
  expect(box!.height).toBeLessThanOrEqual(frame!.height);
  await page.getByRole("button", { name: "Very narrow" }).click();
  await expect(page.locator(".answer")).toContainText("Bigger splash");
  await expect(page.getByRole("img", { name: /your bowl, 40 mm/ })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("link", { name: /Read the study/ })).toHaveAttribute("href", /poseidons-kiss/);
  await expect(page.getByRole("heading", { name: "Try it at home" })).toBeVisible();
  await page.goto("/?playable=true");
  await expect(page.locator("#board").getByText("Squat pan splash")).toBeVisible();
});

test("the tanker brakes in the browser, and its link carries the dividers", async ({ page }) => {
  await page.goto("/c/57/test?set=2");
  await expect(page.getByRole("img", { name: /with 2 dividers/ })).toBeVisible({ timeout: 40_000 });
  await expect(page.locator(".answer")).toContainText("Calmer: the water climbs");
  await page.getByRole("slider").fill("0");
  await expect(page.locator(".answer")).toContainText("No real difference.", { timeout: 40_000 });
  await expect(page.getByRole("button", { name: /Send this to a friend/ })).toBeVisible();
});

test("a link sent to a friend is previewed as the question, and a plain link as the challenge", async ({ request }) => {
  const title = async (path: string) => (await (await request.get(path)).text()).match(/property="og:title" content="([^"]*)"/)?.[1];
  expect(await title("/c/10/test?set=100")).toBe("What shape of toilet doesn’t splash back?");
  expect(await title("/c/14/test?set=300")).toBe("Which speed bump throws you up the least?");
  expect(await title("/c/14")).toBe("The gentle speed bump");
  const [toilet, bump] = await Promise.all(["10", "14"].map((id) => request.get(`/c/${id}/card?play=1`)));
  expect(toilet.headers()["content-type"]).toBe("image/png");
  expect((await toilet.body()).equals(await bump.body())).toBe(false);
});

test("a toilet link opens on the width that was sent, and nonsense is ignored", async ({ page }) => {
  await page.goto("/c/10/test?set=100");
  await expect(page.getByRole("button", { name: "Wider", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/c/10/test?set=9999");
  await expect(page.getByRole("button", { name: "Very wide" })).toHaveAttribute("aria-pressed", "true");
});

test("with motion turned off, the water still shows its splash", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/c/5/test");
  const picture = page.getByRole("img", { name: /Close-up of a stream/ });
  await expect(picture).toBeVisible({ timeout: 40_000 });
  const blue = () => picture.evaluate((el: HTMLCanvasElement) => {
    const d = el.getContext("2d")!.getImageData(0, 0, el.width, el.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i + 2] > d[i] + 60) n++;
    return n / (d.length / 4);
  });
  await expect.poll(blue).toBeGreaterThan(0.05);      // the floor line alone is about 0.01
});

test("the bowl shows its stream landing in simulated water", async ({ page }) => {
  await page.goto("/c/5/test");
  await expect(page.getByRole("img", { name: /Close-up of a stream/ })).toBeVisible({ timeout: 40_000 });
  const said = await page.locator(".answer").textContent();
  await page.getByRole("button", { name: "Steep all the way" }).click();
  await expect(page.locator(".answer")).not.toHaveText(said!);
});

test("water screens for review", async ({ page }) => {
  test.skip(!process.env.SHOTS, "only when asked");
  await page.goto("/c/10/card?play=1");
  await page.screenshot({ path: "shots/play-card.png" });
  for (const [name, width, height] of [["wide", 1280, 800], ["phone", 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const [id, img] of [["10", /your bowl/], ["5", /Close-up/], ["57", /tank with 1/]] as const) {
      await page.goto(`/c/${id}/test`);
      await expect(page.getByRole("img", { name: img })).toBeVisible({ timeout: 40_000 });
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `shots/water-${id}-${name}.png`, fullPage: true });
    }
  }
});
