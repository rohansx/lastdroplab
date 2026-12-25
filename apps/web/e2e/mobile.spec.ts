import { expect, test } from "@playwright/test";
import { person, postRun } from "./helpers";

// Runs in the "mobile" project: 360 px wide, touch.

test("360 px: board and workbench fit, the desk collapses and touch targets are big enough", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.locator("#board .card").first()).toBeVisible();
  // The header stays compact: logo and actions share a row, links sit below, content starts early.
  expect((await page.locator("header.top").boundingBox())!.height).toBeLessThan(120);
  await expect(page.getByRole("link", { name: "Create experiment" })).toBeVisible();
  await page.locator("#board .card h3 a").first().tap();
  await expect(page).toHaveURL(/\/c\/1$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  for (const tab of await page.getByRole("tab").all()) {
    const box = (await tab.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // The desk starts folded on a phone, the tabs work without it, and unfolding it sticks between stations.
  await expect(page.locator(".desk svg")).toBeHidden();
  await page.getByRole("tab", { name: /Test/ }).tap();
  await expect(page).toHaveURL(/\/test$/);
  await expect(page.getByLabel("Trial 1 baseline")).toBeVisible();
  await page.getByText("Workbench map").tap();
  await page.locator('[data-station="discuss"]').tap();
  await expect(page).toHaveURL(/\/discuss$/);
  await expect(page.locator(".desk svg")).toBeVisible();
});

test("360 px: a maker can post a result end to end", async ({ browser }) => {
  const maker = await person(browser, "thumbs");
  await maker.page.setViewportSize({ width: 360, height: 740 });
  await postRun(maker.page, "28");
  await expect(maker.page.locator(".post").first()).toContainText("4 less · 36.4%");
  await maker.context.close();
});

test("reduced motion stops the looping spray", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  await page.goto("/c/70");
  await expect(page.locator(".dash").first()).toHaveCSS("animation-name", "none");   // the plane's drifting flight path holds still
  await page.goto("/c/1/test");
  await expect(page.getByRole("button", { name: "▶ Play" })).toBeVisible();
  expect(await page.locator(".figure animate").count()).toBe(0);
  await page.getByRole("button", { name: "▶ Play" }).click();   // and it can be started on request
  expect(await page.locator(".figure animate").count()).toBeGreaterThan(0);
  await context.close();
});

test("360 px: a play card lands on the model, not past it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "Play now" }).getByRole("link", { name: /stop the wobble/ }).click();
  const title = page.getByRole("region", { name: "Model" }).getByRole("heading", { name: /stop the wobble without/ });
  await expect(title).toBeInViewport();
  await page.waitForTimeout(1500);   // the page used to shift after it had scrolled
  await expect(title).toBeInViewport();
});
