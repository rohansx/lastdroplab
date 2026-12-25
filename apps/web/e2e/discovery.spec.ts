import { expect, test } from "@playwright/test";
import { person, signUpInUi } from "./helpers";

test("board: search, category, sort and list view live in the URL and survive Back", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Can a cold mug steal/ })).toBeVisible();
  const cards = page.locator("#board .card");
  await expect(cards).toHaveCount(21);
  await page.getByRole("button", { name: /Show more/ }).click();
  await expect(cards).toHaveCount(42);

  await page.getByLabel("Search challenges").fill("spoon");
  await expect(page).toHaveURL(/q=spoon/);
  await expect(cards.first()).toContainText("spoon", { ignoreCase: true });
  expect(await cards.count()).toBeLessThan(10);
  await page.getByLabel("Search challenges").fill("zzzz-no-match");
  await expect(page.getByText("No matches. Try another keyword or category.")).toBeVisible();
  await page.getByLabel("Search challenges").fill("");

  await page.getByRole("button", { name: "Bathroom" }).click();
  await expect(page).toHaveURL(/category=Bathroom/);
  await expect(cards.first().locator("small").first()).toContainText("Bathroom");
  await page.getByLabel("Sort").selectOption("newest");
  await page.getByRole("button", { name: /List/ }).click();
  await expect(page).toHaveURL(/view=list/);
  const first = page.locator(".line a").first();
  const title = (await first.textContent())!;
  await first.click();
  await expect(page).toHaveURL(/\/c\//);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(title.replace(/^#\S+ · /, ""));
  await page.goBack();
  await expect(page).toHaveURL(/category=Bathroom.*view=list|view=list.*category=Bathroom/);
  await expect(page.locator(".line").first()).toContainText(title);
});

test("a slow first page does not take back what Show more added", async ({ page }) => {
  let firstPages = 0;
  await page.route(/\/api\/v1\/challenges\?.*cursor=0&size=21/, async (route) => {
    if (firstPages++) await new Promise((done) => setTimeout(done, 3000));   // the page asks again on load; that answer comes late
    await route.continue().catch(() => {});
  });
  await page.goto("/");
  const cards = page.locator("#board .card");
  await expect(cards).toHaveCount(21);
  const late = firstPages > 1 ? page.waitForResponse(/cursor=0&size=21/) : null;
  await page.getByRole("button", { name: /Show more/ }).click();
  await expect(cards).toHaveCount(42);
  expect(late, "this test needs the second request").not.toBeNull();
  await late;
  await page.waitForTimeout(300);
  await expect(cards).toHaveCount(42);
});

test("all 80 seeded challenges have stable URLs", async ({ request }) => {
  for (const id of [1, 9, 40, 80]) {
    const response = await request.get(`/c/${id}`);
    expect(response.status()).toBe(200);
  }
  const page = await (await request.get("/api/v1/challenges?size=50&cursor=50")).json();
  expect(page.total).toBeGreaterThanOrEqual(80);
});

test("workbench: tabs, desk tiles and URLs select the same station, with keyboard and Back", async ({ page }) => {
  await page.goto("/c/2/nonsense");
  await expect(page.getByRole("tab", { name: /Brief/ })).toHaveAttribute("aria-selected", "true");   // unknown -> brief
  await page.locator('[data-station="results"]').click();
  await expect(page).toHaveURL(/\/c\/2\/results$/);
  await expect(page.getByRole("tab", { name: /Results/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("Results");

  await page.getByRole("tab", { name: /Results/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/discuss$/);
  await expect(page.getByRole("tab", { name: /Discuss/ })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page).toHaveURL(/\/brief$/);
  await page.keyboard.press("End");
  await expect(page).toHaveURL(/\/discuss$/);
  await page.goBack();
  await expect(page.getByRole("tab", { name: /Brief/ })).toHaveAttribute("aria-selected", "true");
  // Only the selected tab is a tab stop; the desk tiles are not.
  expect(await page.locator('[role="tab"][tabindex="0"]').count()).toBe(1);
});

test("an upvote started as a guest is finished after sign-up, exactly once", async ({ page }) => {
  await page.goto("/c/21");
  const vote = page.locator('[role="tabpanel"] [data-signal="vote"]');
  await expect(vote).toHaveText("↑ 0");
  await vote.click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await signUpInUi(page, "voter");
  await expect(page).toHaveURL(/\/c\/21$/);
  await expect(vote).toHaveText("↑ 1");
  await expect(vote).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(vote).toHaveText("↑ 1");
  await vote.click();   // and it can be taken back
  await expect(vote).toHaveText("↑ 0");
});

test("vote, follow and save are separate and show up privately in My notebook", async ({ browser }) => {
  const maker = await person(browser, "saver");
  await maker.page.goto("/c/22");
  await maker.page.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(maker.page.getByRole("button", { name: "✓ Following" })).toBeVisible();
  const kept = maker.page.waitForResponse((r) => r.url().endsWith("/save") && r.ok());   // the button changes before the server answers
  await maker.page.getByRole("button", { name: "☆ Save" }).click();
  await kept;
  await expect(maker.page.getByRole("button", { name: "★ Saved" })).toBeVisible();
  await expect(maker.page.locator('[role="tabpanel"] [data-signal="vote"]')).toHaveText("↑ 0");
  await maker.page.goto("/me");
  const section = (name: string) => maker.page.locator("section").filter({ has: maker.page.getByRole("heading", { name }) });
  await expect(section("Following").locator(".line")).toHaveCount(1);
  await expect(section("Saved").locator(".line")).toHaveCount(1);
  await expect(section("Upvoted").locator(".line")).toHaveCount(0);
  await maker.context.close();
});

test("a failed vote rolls back and says why", async ({ browser }) => {
  const maker = await person(browser, "offline");
  await maker.page.goto("/c/23");
  const vote = maker.page.locator('[role="tabpanel"] [data-signal="vote"]');
  await expect(vote).toHaveText("↑ 0");
  await maker.page.route("**/api/v1/challenges/23/vote", (route) => route.abort());
  await vote.click();
  await expect(maker.page.getByRole("alert").filter({ hasText: "offline" })).toBeVisible();
  await expect(vote).toHaveText("↑ 0");
  await expect(vote).toHaveAttribute("aria-pressed", "false");
  await maker.context.close();
});

test("a crafted link cannot cast a vote or send a signed-in visitor off the site", async ({ browser }) => {
  const visitor = await person(browser, "wary");
  const votes = async () => (await (await visitor.context.request.get("/api/v1/challenges/33")).json()).votes;
  const before = await votes();
  await visitor.page.goto("/?vote=33");
  await expect(visitor.page).toHaveURL(/\/$/);          // the parameter is dropped
  expect(await votes()).toBe(before);                   // and nothing was voted
  await visitor.page.goto("/login?next=/%5Cevil.example");
  await expect(visitor.page).toHaveURL(/^http:\/\/127\.0\.0\.1:3100\//);
  await expect(visitor.page.getByRole("heading", { name: "Challenge board" })).toBeVisible();
  await visitor.context.close();
});

test("a visitor can play with a model from the homepage without signing in", async ({ page }) => {
  await page.goto("/");
  const play = page.getByRole("region", { name: "Play now" });
  await expect(play.getByRole("link")).toHaveCount(6);
  await play.getByRole("link", { name: /three streams land/ }).click();
  const model = page.getByRole("region", { name: "Model" });
  await expect(model.getByRole("img", { name: /Bowl from the side/ })).toBeInViewport();   // lands on the toy, not on the method
  await model.getByRole("button", { name: "Find the best settings" }).click();
  await expect(model.getByText("All three land gently.")).toBeVisible();
});

test("a visitor dares a friend, who sees the score to beat and is told when they do", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/c/5/test");
  const model = page.getByRole("region", { name: "Model" });
  const set = async (front: string, back: string) => {
    await model.getByLabel(/Slope at the front/).fill(front);
    await model.getByLabel(/Slope at the back/).fill(back);
  };
  await set("20", "20");
  const mine = (await model.locator(".big").innerText()).match(/→ ([\d.]+)/)![1];
  await model.getByRole("button", { name: /Dare a friend/ }).click();
  await expect(model.getByRole("button", { name: /Link copied/ })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`I got ${mine}°`);
  await page.goto(copied.match(/https?:\S+/)![0]);
  await expect(model.getByText(`A friend got ${mine}°. Can you go lower?`)).toBeInViewport();
  await expect(model.getByText("Their settings: slope at the front 20° · slope at the back 20°")).toBeVisible();
  await model.getByRole("button", { name: "Use their settings" }).click();              // copying a design is a tie, never a win
  await expect(model.getByText(`You matched your friend’s ${mine}°.`)).toBeVisible();
  await set("35", "70");
  await expect(model.getByText(`You beat your friend’s ${mine}°. Dare them back.`)).toBeVisible();
  await model.getByRole("button", { name: "Start over" }).click();
  await expect(model.getByText(`A friend got ${mine}°. Can you go lower?`)).toBeVisible();
  await expect(model.getByRole("button", { name: "Find the best settings" })).toBeHidden();   // only a hint during a dare
  for (const nonsense of ["999,0", "33,33", "abc", "20", ","]) {   // a broken link is just the normal page
    await page.goto(`/c/5/test?try=${nonsense}`);
    await expect(model.getByRole("button", { name: "Find the best settings" })).toBeVisible();
    await expect(model.getByText(/friend (got|’s)/)).toHaveCount(0);
  }
});
