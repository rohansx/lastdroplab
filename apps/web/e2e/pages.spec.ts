import { expect, test } from "@playwright/test";
import { person } from "./helpers";

test("how it works explains the rules and leads back to the board", async ({ page }) => {
  await page.goto("/how");
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(page.getByText("Three kinds of evidence")).toBeVisible();
  await page.getByRole("link", { name: /Pick a challenge/ }).click();
  await expect(page.getByRole("heading", { name: /Challenge board/ })).toBeVisible();
});

test("privacy is one tap from any page", async ({ page }) => {
  await page.goto("/how");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy", exact: true })).toBeVisible();
  await expect(page.getByText("Your email is never shown to other people.")).toBeVisible();
});

test("submitting a near-duplicate offers the existing challenge first", async ({ browser }) => {
  const maker = await person(browser, "dupe");
  await maker.page.goto("/submit");
  await maker.page.getByLabel("Title").fill("Spoon splash in the sink");
  const hint = maker.page.locator(".callout").filter({ hasText: "Is it one of these?" });
  await expect(hint.getByRole("link", { name: /The spoon splash/ })).toHaveAttribute("href", "/c/1");
  await maker.page.getByLabel("Title").fill("Zzqx");
  await expect(hint).toHaveCount(0);
  await maker.context.close();
});

test("a design keeps numbered revisions, and only its owner can add one", async ({ browser }) => {
  const [owner, visitor] = [await person(browser, "owner"), await person(browser, "visitor")];
  await owner.page.goto("/c/35/test");
  await owner.page.getByText("Testing a design you want to name").click();
  await owner.page.getByRole("button", { name: /Describe a new design/ }).click();
  await owner.page.getByLabel("Name").fill("Stepped rim");
  await owner.page.getByRole("button", { name: "Save design" }).click();
  const picker = owner.page.getByLabel("Design under test");
  await expect(picker.locator("option:checked")).toHaveText("Stepped rim · revision 1");
  await owner.page.getByRole("button", { name: /Save current settings as a new revision/ }).click();
  await expect(picker.locator("option:checked")).toHaveText("Stepped rim · revision 2");
  // The build sheet is a file a stranger can rebuild this exact revision from.
  const [sheet] = await Promise.all([
    owner.page.waitForEvent("download"),
    owner.page.getByRole("link", { name: /Download build sheet/ }).click(),
  ]);
  expect(sheet.suggestedFilename()).toBe("Stepped-rim-build-sheet.json");
  const built = JSON.parse((await (await import("node:fs/promises")).readFile(await sheet.path(), "utf8")));
  expect(built.design).toBe("Stepped rim");
  expect(built.revision.number).toBe(2);
  await expect(picker.locator("option", { hasText: "Stepped rim · revision 1" })).toHaveCount(1);   // the old one stays

  await visitor.page.goto("/c/35/test");
  await visitor.page.getByText("Testing a design you want to name").click();
  await visitor.page.getByLabel("Design under test").selectOption({ label: "Stepped rim · revision 2" });
  await expect(visitor.page.getByRole("button", { name: /new revision/ })).toHaveCount(0);
  await Promise.all([owner, visitor].map((p) => p.context.close()));
});

test("my lab: a bio shows on the public profile and updates are marked read once seen", async ({ browser, page: guest }) => {
  const [writer, fan] = [await person(browser, "writer"), await person(browser, "reader")];
  await fan.page.goto("/c/36");
  await fan.page.locator('[role="tabpanel"] [data-signal="follow"]').click();
  await expect(fan.page.getByRole("button", { name: "Mute updates" })).toBeVisible();
  await writer.page.goto("/c/36/discuss");
  await writer.page.getByLabel("Your comment").fill("Has anyone tried a silicone lip?");
  await writer.page.getByRole("button", { name: "Post comment" }).click();
  await expect(writer.page.locator(".post").first()).toContainText("silicone lip");

  const marked = fan.page.waitForResponse((r) => r.url().endsWith("/me/inbox/read"));   // sent once the list is shown
  await fan.page.goto("/me");
  const note = fan.page.getByRole("link", { name: /commented on/ });
  await expect(note.locator("em")).toBeVisible();              // unread marker
  await marked;
  await fan.page.reload();
  await expect(note).toBeVisible();
  await expect(note.locator("em")).toHaveCount(0);             // seen once, so read

  await writer.page.goto("/me");
  await writer.page.getByLabel("Public bio").fill("I weigh towels for fun.");
  await writer.page.getByRole("button", { name: "Save bio" }).click();
  await expect(writer.page.getByRole("status").filter({ hasText: /Saved/i })).toBeVisible();
  await guest.goto(`/u/${writer.handle}`);
  await expect(guest.getByText("I weigh towels for fun.")).toBeVisible();
  await guest.goto("/u/nobody-by-this-name");
  await expect(guest.getByRole("heading", { name: "Maker not found" })).toBeVisible();
  await Promise.all([writer, fan].map((p) => p.context.close()));
});

test("the research shelf states its doubts, and every entry leads to a live challenge", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Research" }).click();
  await expect(page.getByRole("heading", { name: "What can we reproduce?" })).toBeVisible();
  const entries = page.getByRole("article");
  await expect(entries).toHaveCount(6);
  const leadsTo = ["The splash-free bowl", "The wobbly chair", "The chai that stays hot", "The untippable cup", "Squat pan splash", "One sheet, longest flight"];
  for (const [i, entry] of (await entries.all()).entries()) {
    await expect(entry.getByText("Doubts")).toBeVisible();
    await expect(entry.getByRole("link", { name: /opens another site/ })).toHaveAttribute("rel", "noopener");
    const id = (await entry.locator('a[href^="/c/"]').getAttribute("href"))!.split("/")[2];
    expect((await (await request.get(`/api/v1/challenges/${id}`)).json()).title).toBe(leadsTo[i]);
  }
});
