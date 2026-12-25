import { expect, test, type Page } from "@playwright/test";

const cup = (page: Page) => page.getByRole("region", { name: "Chai cup" });
const shown = async (page: Page) => (await cup(page).locator(".big").innerText()).match(/^([\d.]+) min/)![1];

for (const [width, height] of [[360, 740], [1280, 720]]) {
  test(`${width}×${height}: the question, the control and the score are on the first screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const slider = cup(page).getByRole("slider", { name: /Warm the cup first/ });
    for (const part of [page.getByRole("heading", { level: 1 }), slider, cup(page).locator(".big"), cup(page).getByText("Model estimate")]) {
      const box = (await part.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // The keyboard works, the score follows, and nothing jumps under the thumb.
    const before = (await slider.boundingBox())!.y, start = await shown(page);
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("5");
    await expect(cup(page).getByRole("status")).toContainText("longer than the usual cup");
    expect(await shown(page)).not.toBe(start);
    expect(Math.abs((await slider.boundingBox())!.y - before)).toBeLessThan(2);
    await cup(page).getByRole("button", { name: /Reset/ }).click();
    expect(await shown(page)).toBe(start);
    await expect(cup(page).getByRole("link", { name: "Try it with a real mug" })).toHaveCount(0);
  });
}

test("the same cup scores the same on the homepage, the test and the dare a friend opens", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const sent: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/v1/events")) sent.push(r.postDataJSON().name); });
  await page.goto("/");
  const slider = cup(page).getByRole("slider", { name: /Warm the cup first/ });
  await slider.press("End");
  const score = await shown(page);
  await slider.press("ArrowLeft");
  await slider.press("End");
  expect([...new Set(sent.filter((n) => n.startsWith("home_") && n !== "home_ready_fast"))]).toEqual(   // the server also counts each once a day
    ["home_opened", "home_changed", "home_changed_fast", "home_replayed"]);

  await cup(page).getByRole("button", { name: /Challenge a friend/ }).click();
  await expect(cup(page).getByRole("button", { name: /Link copied/ })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`${score} min`);
  await cup(page).getByRole("link", { name: /See the full test/ }).click();
  const model = page.getByRole("region", { name: "Model" });
  await expect(model.locator(".big")).toContainText(`→ ${score} min`);

  await page.goto(copied.match(/https?:\S+/)![0]);
  await expect(model.getByText(`A friend got ${score} min. Can you go higher?`)).toBeVisible();
  await expect(model.locator(".big")).not.toContainText(`→ ${score} min`);            // a dare starts from the usual cup
  await page.goto("/c/80/test?try=50,8,50");
  await expect(model.getByText(/the best this model gives\. Can you match it\?/)).toBeVisible();
});

test("a real mug link opens the home guide", async ({ page }) => {
  await page.goto("/");
  await cup(page).getByRole("slider", { name: /Warm the cup first/ }).press("End");
  await cup(page).getByRole("link", { name: "Try it with a real mug" }).click();
  await expect(page.getByText("Do it the usual way.")).toBeInViewport();
});

test("when a browser will not copy, the link is there to select", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
  });
  await page.goto("/");
  await cup(page).getByRole("slider", { name: /Warm the cup first/ }).press("End");
  await cup(page).getByRole("button", { name: /Challenge a friend/ }).click();
  await expect(cup(page).getByLabel("Copy this link")).toHaveValue(/\/c\/80\/test\?try=80,4,50$/);
});

test("closing the share sheet stays quiet", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: () => Promise.reject(new DOMException("closed", "AbortError")) });
  });
  await page.goto("/");
  await cup(page).getByRole("slider", { name: /Warm the cup first/ }).press("End");
  await cup(page).getByRole("button", { name: /Challenge a friend/ }).click();
  await expect(cup(page).getByLabel("Copy this link")).toHaveCount(0);
});

test("each dare has its own picture and words, and a broken one falls back to the challenge", async ({ request }) => {
  const [a, b] = await Promise.all(["80,4,50", "50,8,50"].map((s) => request.get(`/c/80/card?try=${s}`)));
  expect(a.headers()["content-type"]).toBe("image/png");
  expect((await a.body()).equals(await b.body())).toBe(false);
  const html = await (await request.get("/c/80/test?try=80,4,50")).text();
  expect(html).toMatch(/property="og:title" content="A friend got [\d.]+ min\. Can you beat it\?"/);
  expect(html).toContain("/c/80/card?try=80,4,50");
  expect(await (await request.get("/c/80/test?try=999,4,50")).text()).toContain("/c/80/opengraph-image");
  expect((await request.get("/c/80/card?try=nonsense")).status()).toBe(200);
});

test("the board can show only what is playable", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Playable now/ }).click();
  await expect(page).toHaveURL(/playable=true/);
  await expect(page.locator("#board .card")).toHaveCount(11);
  await expect(page.locator("#board .card").filter({ hasText: "Play it here" })).toHaveCount(11);
});

test("a visitor sees an example and what review means before being asked to sign in", async ({ page }) => {
  await page.goto("/submit");
  await expect(page.getByText("The leaky lunchbox")).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in to start/ })).toHaveAttribute("href", "/login?next=%2Fsubmit");
});

test("cards and tests say what you need at home", async ({ page }) => {
  await page.goto("/?q=spoon+splash");
  await expect(page.locator("#board .card").first()).toContainText("You need: spoon, dry towels, kitchen scale");
  await page.goto("/c/1/test");
  await expect(page.getByText("You need: spoon, dry towels, kitchen scale.")).toBeVisible();
});

test("a test says which study it comes from", async ({ page }) => {
  await page.goto("/c/71/test");
  await expect(page.getByRole("link", { name: /four legged tables/ })).toHaveAttribute("href", /arxiv\.org/);
  await page.goto("/c/26/test");
  await expect(page.getByText("Do it the usual way.")).toBeVisible();
  await expect(page.getByText("Where this comes from")).toHaveCount(0);
});

test("home screens for review", async ({ page }) => {
  test.skip(!process.env.SHOTS);
  await page.goto("/");
  for (const [width, height] of [[360, 740], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(cup(page).locator(".big")).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `shots/home-${width}.png` });
    await cup(page).getByRole("slider", { name: /Warm the cup first/ }).press("End");
    await page.waitForTimeout(800);
    await page.screenshot({ path: `shots/home-${width}-full.png`, fullPage: true });
    await page.goto("/c/80/test?try=80,4,50");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `shots/dare-${width}.png` });
  }
  await page.goto("/c/80/card?try=80,4,50");
  await page.screenshot({ path: "shots/card.png" });
});
