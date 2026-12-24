import { expect, test } from "@playwright/test";
import { accept, evidence, person, postRun, reviewer, admin } from "./helpers";

test("share card: every challenge has a preview image and the tags that point at it", async ({ request }) => {
  const image = await request.get("/c/1/opengraph-image");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toContain("image/png");
  expect((await image.body()).length).toBeGreaterThan(5000);
  const html = await (await request.get("/c/1")).text();
  expect(html).toContain('property="og:image"');
  expect(html).toContain("/c/1/opengraph-image");
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  expect(await (await request.get("/")).text()).toMatch(/property="og:image" content="[^"]+opengraph-image/);
  expect((await request.get("/c/does-not-exist/opengraph-image")).status()).toBe(200);   // falls back to the site card
});

test("a reviewer revises the method; a maker mid-test is told instead of being scored under it", async ({ browser }) => {
  const [editor, maker] = [await reviewer(browser), await person(browser, "midtest")];
  await maker.page.goto("/c/34/test");
  await expect(maker.page.getByText("Method v1")).toBeVisible();
  for (const n of [1, 2, 3]) {
    await maker.page.getByLabel(`Trial ${n} baseline`).fill("10");
    await maker.page.getByLabel(`Trial ${n} your design`).fill("7");
  }
  await maker.page.getByLabel("Notes").fill("Started before the method changed.");
  await maker.page.locator('input[type="file"]').setInputFiles(evidence);

  await editor.page.goto("/c/34/test");
  await editor.page.getByText("Revise the method (reviewers)").click();
  await editor.page.getByLabel("Unit", { exact: true }).fill("ml");
  await editor.page.locator('textarea[name="method"]').fill("Catch the drips in a measuring cup for 60 seconds.");
  await editor.page.getByRole("button", { name: "Publish new version" }).click();
  await expect(editor.page.getByText("Method v2 is now active.")).toBeVisible();
  await expect(editor.page.getByText("Method v2", { exact: true })).toBeVisible();

  await maker.page.getByRole("button", { name: /Post result/ }).click();
  await expect(maker.page.getByRole("alert").filter({ hasText: "The test method changed" })).toBeVisible();
  await expect(maker.page.getByLabel("Trial 3 your design")).toHaveValue("7");   // nothing lost
  await maker.page.reload();
  await expect(maker.page.getByText("Method v2", { exact: true })).toBeVisible();
  await expect(maker.page.getByText("Catch the drips in a measuring cup")).toBeVisible();
  await Promise.all([editor, maker].map((p) => p.context.close()));
});

test("a reviewer archives and reopens a challenge from its own page", async ({ browser, page: guest }) => {
  const editor = await reviewer(browser);
  await editor.page.goto("/c/29");
  await editor.page.getByText("Reviewer tools").click();
  await editor.page.getByLabel(/Reason/).fill("Duplicate of the tumbler challenge.");
  await editor.page.getByRole("button", { name: "Archive challenge" }).click();
  await expect(editor.page.locator(".tag.archived")).toBeVisible();

  await guest.goto("/c/29");                                  // it was public, so the record stays readable
  await expect(guest.getByText("Duplicate of the tumbler challenge.")).toBeVisible();
  await guest.goto("/c/29/test");
  await expect(guest.getByLabel("Trial 1 baseline")).toHaveCount(0);   // but no new work
  const board = await (await guest.request.get("/api/v1/challenges?q=&size=50")).json();
  expect(board.items.map((c: { id: string }) => c.id)).not.toContain("29");

  await editor.page.getByRole("button", { name: "Reopen for testing" }).click();   // the tools stay open
  await expect(editor.page.locator(".tag.testing")).toBeVisible();
  await editor.context.close();
});

test("a duplicate is merged from its own page and from the desk", async ({ browser, page: guest }) => {
  const [editor, maker] = [await reviewer(browser), await person(browser, "double")];
  await editor.page.goto("/c/33");
  await editor.page.getByText("Reviewer tools").click();
  await editor.page.getByLabel(/Duplicate of/).fill("http://127.0.0.1:3100/c/34/test");
  await editor.page.getByRole("button", { name: "Merge into that challenge" }).click();
  await expect(editor.page.getByText("Merged.")).toBeVisible();
  await guest.goto("/c/33");
  await guest.getByText("This continues in").getByRole("link").click();
  await expect(guest).toHaveURL(/\/c\/34/);
  await editor.page.getByRole("button", { name: "Reopen for testing" }).click();
  await expect(editor.page.getByText("Merged.")).toHaveCount(0);

  const made = await maker.page.request.post("/api/v1/challenges", {
    data: { title: "My untippable cup idea", category: "Kitchen", brief: "Cups tip over.", metric: "Angle (deg)" } });
  const { id } = await made.json();
  await maker.page.request.post(`/api/v1/challenges/${id}/submit`);
  await editor.page.goto("/review");
  const card = editor.page.locator(".desk-card", { hasText: "My untippable cup idea" });
  await card.getByText(/Possible duplicates/).click();
  await card.getByRole("button", { name: "Merge into The untippable cup" }).click();
  await expect(card).toHaveCount(0);
  await maker.page.goto(`/c/${id}`);
  await expect(maker.page.getByRole("link", { name: /The untippable cup/ })).toBeVisible();
  await Promise.all([editor, maker].map((p) => p.context.close()));
});

test("following shows a mute switch that sticks", async ({ browser }) => {
  const fan = await person(browser, "fan");
  await fan.page.goto("/c/30");
  await expect(fan.page.getByRole("button", { name: "Mute updates" })).toHaveCount(0);
  await fan.page.locator('[role="tabpanel"] [data-signal="follow"]').click();
  await fan.page.getByRole("button", { name: "Mute updates" }).click();
  await expect(fan.page.getByRole("button", { name: /Updates muted/ })).toHaveAttribute("aria-pressed", "true");
  await fan.page.reload();
  await expect(fan.page.getByRole("button", { name: /Updates muted/ })).toBeVisible();
  await fan.page.locator('[role="tabpanel"] [data-signal="follow"]').click();   // unfollow removes the switch
  await expect(fan.page.getByRole("button", { name: /Updates muted|Mute updates/ })).toHaveCount(0);
  await fan.context.close();
});

test("an accepted result reaches the home page and the weekly numbers", async ({ browser, page: guest }) => {
  const [editor, maker] = [await reviewer(browser), await person(browser, "fresh")];
  await guest.goto("/c/32");                                  // a guest opening a brief is counted once
  await guest.goto("/c/32/test");
  await guest.reload();
  const run = await postRun(maker.page, "32");
  await expect(maker.page.locator('.callout[role="status"]')).toContainText("Posted: 4 g less · 36.4%");
  await expect(maker.page.getByRole("button", { name: /Challenge a friend/ })).toBeVisible();   // the share moment
  await guest.goto("/");
  const strip = guest.getByRole("region", { name: "Latest results" });
  await expect(strip.locator('a[href^="/c/32/results"]')).toHaveCount(0);   // pending work is not news
  await accept(editor, "32");
  await guest.reload();
  await expect(strip.locator('a[href^="/c/32/results"]')).toBeVisible();
  await expect(strip).toContainText("36.4%");
  await guest.goto("/c/32");                                  // one repeat away: that is now the main call to action
  await guest.getByRole("button", { name: /Repeat the leading result/ }).click();
  await expect(guest).toHaveURL(/\/c\/32\/results$/);
  await expect(guest.getByRole("button", { name: /Repeat this test/ })).toBeVisible();
  await guest.goto("/");
  await strip.locator('a[href^="/c/32/results"]').click();
  await expect(guest.locator(".post.target, .post").first()).toContainText(`@${maker.handle}`);

  // The home page puts challenges that are one repeat from confirmed in front of visitors.
  await guest.goto("/");
  const rail = guest.getByRole("region", { name: "Needs a repeat" });
  await expect(rail.locator(".card").first()).toBeVisible();
  await expect(rail.locator(".card small").first()).toContainText("Needs a repeat");
  // Each one names who made the unchecked claim and dares the visitor to check it.
  const dare = rail.locator(".card", { hasText: `@${maker.handle} says` });
  await expect(dare).toContainText("Nobody has checked.");
  await dare.getByRole("link", { name: /Prove it/ }).click();
  await expect(guest).toHaveURL(/\/c\/32$/);
  await expect(guest.getByRole("button", { name: /Repeat the leading result/ })).toBeVisible();

  // The makers list tells the signed-in maker where they stand and what would move them up.
  await maker.page.goto("/makers");
  await expect(maker.page.locator("tr.me")).toContainText(`@${maker.handle}`);
  await expect(maker.page.getByRole("status")).toContainText(/You (are #\d+|lead the lab)/);
  await guest.goto("/makers");
  await expect(guest.locator("tr.me")).toHaveCount(0);

  // The maker's own accepted result invites them to share it, and their profile has a share card too.
  await maker.page.goto(`/c/32/results?run=${run}`);
  const live = maker.page.locator('.callout[role="status"]');
  await expect(live).toContainText("Your result is live: 4 g less");
  await expect(live.getByRole("button", { name: /Ask someone to repeat it/ })).toBeVisible();
  await guest.goto(`/c/32/results?run=${run}`);
  await expect(guest.locator('.callout[role="status"]')).toHaveCount(0);       // only for the maker
  const card = await guest.request.get(`/u/${maker.handle}/opengraph-image`);
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toContain("image/png");
  expect(await (await guest.request.get(`/u/${maker.handle}`)).text()).toContain(`<title>@${maker.handle}`);

  await editor.page.goto("/review");
  await editor.page.getByRole("tab", { name: "Numbers" }).click();
  const tile = (name: string) => editor.page.locator(".stats > div").filter({ hasText: name }).locator("b");
  await expect(tile("Runs submitted")).not.toHaveText("0");
  await expect(tile("Briefs opened")).not.toHaveText("0");
  await expect(tile("Tests started")).not.toHaveText("0");
  await expect(tile("Brief to test")).toHaveText(/%$/);
  await Promise.all([editor, maker].map((p) => p.context.close()));
});

test("an admin adds a disclosed sponsor to a brief; reviewers cannot", async ({ browser, page: guest }) => {
  const host = await admin(browser);
  await host.page.goto("/c/31");
  await host.page.getByText("Reviewer tools").click();
  await host.page.getByLabel(/Sponsor name/).fill("Acme Kitchenware");
  await host.page.getByLabel("Sponsor link").fill("https://acme.example/lab");
  await host.page.getByRole("button", { name: "Save sponsor" }).click();
  await expect(host.page.getByText("Sponsored by", { exact: true })).toBeVisible();

  await guest.goto("/c/31");
  const link = guest.getByRole("link", { name: /Acme Kitchenware/ });
  await expect(link).toHaveAttribute("rel", /sponsored/);
  await expect(guest.getByText("They cannot review results or change rankings.")).toBeVisible();
  await guest.goto("/?q=" + encodeURIComponent((await guest.title()).split(" · ")[0]) + "#board");
  await expect(guest.locator("#board .card", { hasText: "Sponsored by Acme Kitchenware" })).toBeVisible();

  const editor = await reviewer(browser);
  await editor.page.goto("/c/31");
  await editor.page.getByText("Reviewer tools").click();
  await expect(editor.page.getByRole("button", { name: "Archive challenge" })).toBeVisible();
  await expect(editor.page.getByLabel(/Sponsor name/)).toHaveCount(0);
  await Promise.all([host, editor].map((p) => p.context.close()));
});
