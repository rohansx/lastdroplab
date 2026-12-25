import { expect, test } from "@playwright/test";
import { accept, person, postRun, reviewer, type Person, evidence, clip } from "./helpers";

test.describe.configure({ mode: "serial" });

test.describe("result, review, repeat, replicated", () => {
  const challenge = "24";
  let asha: Person, ravi: Person, editor: Person;
  let original: string;

  test.beforeAll(async ({ browser }) => {
    [asha, ravi, editor] = [await person(browser, "asha"), await person(browser, "ravi"), await reviewer(browser)];
  });
  test.afterAll(async () => {
    await Promise.all([asha, ravi, editor].map((p) => p.context.close()));
  });

  test("a maker describes a design and posts the golden fixture", async () => {
    const page = asha.page;
    await page.goto(`/c/${challenge}/test`);
    await page.getByText("Testing a design you want to name").click();
    await page.getByRole("button", { name: /Describe a new design/ }).click();
    await page.getByLabel("Name").fill("Rack tilted 30°");
    await page.getByLabel("What did you change?").fill("Raised the back of the rack by 4 cm.");
    await page.getByLabel("How may others use this design?").selectOption("CC BY 4.0");
    await page.getByRole("button", { name: "Save design" }).click();
    await expect(page.getByLabel("Design under test")).toContainText("Rack tilted 30° · revision 1");
    await expect(page.getByText("Licence: CC BY 4.0.")).toBeVisible();

    await page.getByLabel("Trial 1 baseline").fill("12");
    await page.getByLabel("Trial 1 your design").fill("7");
    await page.reload();   // the draft survives a reload
    await expect(page.getByLabel("Trial 1 baseline")).toHaveValue("12");

    original = await postRun(page, challenge);
    const card = page.locator(`#run-${original}`);
    await expect(card).toContainText("4 g less · 36.4%");
    await expect(card).toContainText("Pending review");
    await expect(page.getByRole("status").filter({ hasText: "Posted:" })).toBeVisible();
  });

  test("a pending run is invisible to guests, even by direct link", async ({ page }) => {
    await page.goto(`/c/${challenge}/results?run=${original}`);
    await expect(page.getByText(/^No results yet\./)).toBeVisible();
    expect((await page.request.get(`/api/v1/runs/${original}`)).status()).toBe(404);
  });

  test("a reviewer accepts it and it becomes the ranked result", async ({ page }) => {
    await accept(editor, challenge);
    await page.goto(`/c/${challenge}/results`);
    const card = page.locator(`#run-${original}`);
    await expect(card).toContainText("#1");
    await expect(card).toContainText("Accepted");
    await expect(card).toContainText("Rack tilted 30° revision 1");
    await expect(card).toContainText("over 3 paired trials");
    await expect(card.locator(".thumbs img")).toBeVisible();   // evidence is public once accepted
    await expect(page.locator(".tag.testing")).toHaveText("Needs a repeat");
    await page.goto("/?sort=replication");
    await expect(page.locator("#board .card").filter({ hasText: "Shampoo leftovers" })).toBeVisible();
  });

  test("the maker cannot repeat their own run; another maker can", async () => {
    await asha.page.goto(`/c/${challenge}/results`);
    await expect(asha.page.getByRole("button", { name: /Repeat this test/ })).toHaveCount(0);

    await ravi.page.goto(`/c/${challenge}/results`);
    await ravi.page.getByRole("button", { name: /Repeat this test/ }).click();
    await expect(ravi.page).toHaveURL(new RegExp(`/test\\?repeat=${original}`));
    await expect(ravi.page.getByText(/Independent repeat of @asha/)).toBeVisible();
    await expect(ravi.page.getByLabel("Design under test")).toBeDisabled();
    const repeat = await postRun(ravi.page, challenge, [[12, 8], [11, 7], [10, 6.5]], `?repeat=${original}`, clip());
    await expect(ravi.page.locator(`#run-${repeat}`)).toContainText("Repeat · agrees");
  });

  test("accepting the agreeing repeat marks the challenge replicated and credits the tester", async ({ page }) => {
    await accept(editor, challenge);
    await page.goto(`/c/${challenge}`);
    await expect(page.locator(".tag.replicated")).toHaveText("Replicated");
    await page.goto(`/c/${challenge}/results`);
    await expect(page.locator(`#run-${original}`)).toContainText("Repeated ×1");
    // A confirmed challenge opens with a plain-language case study naming who measured and who repeated it.
    const study = page.getByRole("region", { name: "Case study" });
    await expect(study).toContainText("What worked:");
    await expect(study).toContainText("4 g less (36.4%)");
    await expect(study).toContainText(`Measured by @${asha.handle}, repeated by @${ravi.handle}`);
    await expect(study.getByRole("button", { name: /Share the finding/ })).toBeVisible();
    // The repeat was filmed, so anyone can watch it, signed in or not.
    await expect(study.getByText(`The repeat, filmed by @${ravi.handle}`)).toBeVisible();
    const film = await page.request.get((await study.locator("video").getAttribute("src"))!);
    expect([film.status(), film.headers()["content-type"]]).toEqual([200, "video/mp4"]);
    // Shared links to a confirmed challenge preview the finding itself.
    await page.goto(`/c/${challenge}`);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content",
      new RegExp(`^Confirmed: .*4 g less \\(36\\.4%\\)\\. Measured by @${asha.handle}, repeated by @${ravi.handle}\\.`));
    // The home page leads with the confirmed finding and links to its case study.
    await page.goto("/");
    const finding = page.getByRole("region", { name: "Confirmed findings" }).locator(".callout", { hasText: `@${asha.handle}` });
    await expect(finding).toContainText(`repeated by @${ravi.handle}`);
    await finding.getByRole("link", { name: /Read the case study/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${challenge}/results$`));
    await page.goto("/makers");
    const row = page.locator("tr").filter({ hasText: `@${ravi.handle}` });
    await expect(row.locator("td").nth(3)).toHaveText("1");   // repeats
    await expect(row.locator("td").nth(4)).toHaveText("3");   // credit
    await page.goto(`/u/${ravi.handle}`);
    await expect(page.locator(".stats .north b")).toHaveText("1");
    // The maker who was repeated hears about it.
    await asha.page.goto("/me");
    await expect(asha.page.getByText(/has been independently repeated/)).toBeVisible();
  });
});

test("invalid and incomplete readings are refused without losing the form", async ({ browser }) => {
  const maker = await person(browser, "careful");
  const page = maker.page;
  await page.goto("/c/25/test");
  await page.getByLabel("Trial 1 baseline").fill("9");
  await page.getByLabel("Trial 1 your design").fill("4");
  await page.getByLabel("Notes").fill("Only one trial so far.");
  await page.getByLabel("Trial 2 baseline").fill("8");
  await page.getByRole("button", { name: "Remove trial 3" }).click();
  await page.getByRole("button", { name: /Post result/ }).click();   // trial 2 is half filled: browser validation stops it
  await expect(page).toHaveURL(/\/c\/25\/test$/);
  await page.getByRole("button", { name: "Remove trial 2" }).click();
  await expect(page.getByText(/Add 2 more to be ranked/)).toBeVisible();
  await page.getByRole("button", { name: /Post result/ }).click();   // no photo yet: asked for, readings kept
  await expect(page.getByRole("alert").filter({ hasText: "Add a photo or video" })).toBeVisible();
  await expect(page.getByLabel("Trial 1 your design")).toHaveValue("4");
  await page.locator('input[type="file"]').setInputFiles(evidence);
  await page.getByRole("button", { name: /Post result/ }).click();
  await expect(page).toHaveURL(/\/results\?run=/);
  await expect(page.locator(".post").first()).toContainText("5 ml less · 55.6%");
  await maker.context.close();
});

test("a lost connection keeps the readings and offers a retry", async ({ browser }) => {
  const maker = await person(browser, "flaky");
  const page = maker.page;
  await page.goto("/c/26/test");
  for (const n of [1, 2, 3]) {
    await page.getByLabel(`Trial ${n} baseline`).fill("10");
    await page.getByLabel(`Trial ${n} your design`).fill("6");
  }
  await page.getByLabel("Notes").fill("Dividers in the tray.");
  await page.locator('input[type="file"]').setInputFiles(evidence);
  await page.route("**/api/v1/runs", (route) => route.abort());
  await page.getByRole("button", { name: /Post result/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "offline" })).toBeVisible();
  await expect(page.getByLabel("Trial 3 your design")).toHaveValue("6");
  await page.unroute("**/api/v1/runs");
  await page.getByRole("button", { name: /Post result/ }).click();
  await expect(page).toHaveURL(/\/results\?run=/);
  const mine = await (await maker.context.request.get("/api/v1/me/lab")).json();
  expect(mine.runs).toHaveLength(1);   // the retry did not create a duplicate
  await maker.context.close();
});

test("decibel results show an absolute difference and no percentage", async ({ browser }) => {
  const maker = await person(browser, "quiet");
  await postRun(maker.page, "6", [[60, 54], [61, 55], [59, 53]]);
  const card = maker.page.locator(".post").first();
  await expect(card).toContainText("6 dB less");
  await expect(card).not.toContainText("%");
  await maker.context.close();
});

test("3D inspect loads on request, keeps the readings and falls back to the flat view", async ({ browser }) => {
  const maker = await person(browser, "orbit");
  const page = maker.page;
  await page.goto("/c/1/test");
  await page.getByLabel("Trial 1 baseline").fill("12");
  await expect(page.locator("canvas")).toHaveCount(0);   // nothing 3D until asked
  await page.getByRole("button", { name: /Inspect in 3D/ }).click();
  await expect(page.locator(".viewer canvas").or(page.getByRole("button", { name: "Retry 3D" }))).toBeVisible();
  await expect(page.getByText(/Nozzle height/)).toBeVisible();   // dimensions readable outside the canvas
  await page.getByRole("button", { name: "35°" }).click();
  await expect(page.getByText(/35° about the bowl centre/)).toBeVisible();
  // Two designs side by side. A phone shows one at a time and keeps both.
  await page.getByRole("button", { name: "Side by side" }).click();
  await expect(page.locator(".viewer canvas")).toHaveCount(2);
  await expect(page.getByText("B: your design, 35°. A drawing, not a measured result")).toBeVisible();
  await expect(page.getByText("A: baseline, 0°")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(page.getByText("A: baseline, 0°")).toBeHidden();
  await page.getByRole("button", { name: "A: baseline" }).click();
  await expect(page.getByText("A: baseline, 0°")).toBeVisible();
  await expect(page.getByText(/B: your design, 35/)).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: /Flat view|Close/ }).click();
  await expect(page.getByRole("img", { name: /spoon tilted 35 degrees/ })).toBeVisible();
  await expect(page.getByLabel("Trial 1 baseline")).toHaveValue("12");
  await maker.context.close();
});
