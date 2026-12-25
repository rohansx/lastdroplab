import { expect, test } from "@playwright/test";
import { admin, person, reviewer } from "./helpers";

test("a brief goes from draft to review to the public board", async ({ browser, page: guest }) => {
  const maker = await person(browser, "author");
  const editor = await reviewer(browser);
  const page = maker.page;
  const title = `The leaky lunchbox ${Date.now() % 10000}`;

  await page.goto("/submit");
  await page.getByLabel("Title").fill("The spoon splash again");
  await expect(page.getByText("Is it one of these?")).toBeVisible();   // duplicates suggested before posting
  await expect(page.getByRole("link", { name: /The spoon splash/ })).toBeVisible();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("What goes wrong?").fill("Curry escapes into my bag on the commute.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved. Only you can see it.")).toBeVisible();
  await expect(page).toHaveURL(/draft=/);
  const id = new URL(page.url()).searchParams.get("draft")!;

  await guest.goto(`/c/${id}`);
  await expect(guest.getByRole("heading", { name: "This challenge is not available" })).toBeVisible();

  await page.getByRole("button", { name: /Submit for review/ }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${id}$`));
  await expect(page.getByText("Waiting for review.")).toBeVisible();

  // The author left the measurement empty, so the reviewer defines it, after first sending it back once.
  await editor.page.goto("/review");
  const card = editor.page.locator(".post").filter({ hasText: title });
  await expect(card).toContainText("Author asked for help defining the measurement");
  await card.getByLabel("Reason, if you request changes").fill("Say which lunchbox you tested.");
  await card.getByRole("button", { name: "Request changes" }).click();
  await expect(card).toHaveCount(0);

  await page.goto("/me");
  await expect(page.getByText("Changes requested on")).toBeVisible();
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page.getByText("Say which lunchbox you tested.")).toBeVisible();
  await page.getByLabel("What goes wrong?").fill("Curry escapes from a 600 ml clip-lid lunchbox on the commute.");
  await page.getByRole("button", { name: /Submit for review/ }).click();
  await expect(page.getByText("Waiting for review.")).toBeVisible();

  await editor.page.reload();
  await card.getByLabel("Measurement, with the unit in brackets").fill("Leak (g)");
  await card.getByLabel("Test method").fill("Fill with 200 ml of water and shake for 10 seconds over a weighed towel.");
  await card.getByRole("button", { name: "Publish" }).click();
  await expect(card).toHaveCount(0);

  await guest.goto("/?sort=newest");
  await expect(guest.locator("#board .card").first()).toContainText(title);
  await guest.goto(`/c/${id}/test`);
  await expect(guest.getByText("Write down the number: leak (g).")).toBeVisible();
  await expect(guest.getByLabel("Trial 1 baseline")).toBeVisible();
  // Authors cannot upvote their own brief.
  await page.goto(`/c/${id}`);
  await page.locator('[role="tabpanel"] [data-signal="vote"]').click();
  await expect(page.getByText("You cannot upvote your own brief.")).toBeVisible();
  await Promise.all([maker, editor].map((p) => p.context.close()));
});

test("threads: comment, reply, edit, helpful, pin, report and hide", async ({ browser, page: guest }) => {
  const [asha, ravi, editor] = [await person(browser, "asha"), await person(browser, "ravi"), await reviewer(browser)];
  const url = "/c/27/discuss";

  await asha.page.goto(url);
  await asha.page.getByLabel("Your comment").fill("Try a ring instead of a mound.");
  await asha.page.getByRole("button", { name: "Post comment" }).click();
  const top = asha.page.locator(".post").filter({ hasText: "Try a ring instead of a mound." });
  await expect(top).toBeVisible();
  await expect(asha.page.getByRole("tab", { name: "Discuss 1" })).toBeVisible();
  await top.getByRole("button", { name: "Edit" }).click();
  await asha.page.getByLabel("Edit comment").fill("Try a ring instead of a mound. Leave the centre empty.");
  await asha.page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(asha.page.locator(".post").first()).toContainText("edited");

  await ravi.page.goto(url);
  const seen = ravi.page.locator(".post").filter({ hasText: "Leave the centre empty." }).first();
  await expect(seen.getByRole("button", { name: "Edit" })).toHaveCount(0);   // not the author
  await seen.getByRole("button", { name: /Helpful/ }).click();
  await expect(seen.getByRole("button", { name: "Helpful 1" })).toHaveAttribute("aria-pressed", "true");
  await seen.getByRole("button", { name: "Reply" }).click();
  await ravi.page.getByLabel("Your reply").fill("Buy cheap watches at my site");
  await ravi.page.locator("form").getByRole("button", { name: "Reply" }).click();
  await expect(ravi.page.locator(".post.reply")).toContainText("Buy cheap watches");
  await expect(ravi.page.locator(".post.reply").getByRole("button", { name: "Reply" })).toHaveCount(0);   // one level

  // The reply notifies the author, with a deep link back to it.
  await asha.page.goto("/me");
  await asha.page.getByRole("link", { name: /commented on/ }).click();
  await expect(asha.page).toHaveURL(/discuss\?comment=/);
  await expect(asha.page.locator(".post.target")).toContainText("Buy cheap watches");
  await asha.page.locator(".post.target").getByRole("button", { name: "Report" }).click();
  await asha.page.getByLabel(/What is wrong/).fill("Advertising");
  await asha.page.getByRole("button", { name: "Send report" }).click();
  await expect(asha.page.getByText("Thanks. A reviewer will take a look.")).toBeVisible();

  await editor.page.goto(url);
  await editor.page.locator(".post").first().getByRole("button", { name: "Pin as method note" }).click();
  await expect(editor.page.locator(".post.pinned")).toContainText("Method note");
  await editor.page.goto("/review");
  await editor.page.getByRole("tab", { name: /Reports/ }).click();
  const report = editor.page.locator(".post").filter({ hasText: "Buy cheap watches" });
  await report.getByLabel("Decision note (required)").fill("Spam");
  await report.getByRole("button", { name: /Uphold and hide/ }).click();
  await expect(report).toHaveCount(0);
  await editor.page.getByRole("tab", { name: "History" }).click();
  await expect(editor.page.getByText("report.upheld").first()).toBeVisible();

  await guest.goto(url);
  await expect(guest.getByText("Buy cheap watches")).toHaveCount(0);
  await expect(guest.getByRole("tab", { name: "Discuss 1" })).toBeVisible();   // hidden comments leave the count
  await expect(guest.locator(".post.pinned")).toContainText("Leave the centre empty.");

  // The appeal path: a reviewer restores the comment from the decision history.
  await editor.page.getByRole("button", { name: "Restore comment" }).first().click();
  await guest.reload();
  await expect(guest.getByText("Buy cheap watches")).toBeVisible();
  await expect(guest.getByRole("tab", { name: "Discuss 2" })).toBeVisible();
  await Promise.all([asha, ravi, editor].map((p) => p.context.close()));
});

test("a maker whose comment was removed learns why, appeals once, and an admin puts it back", async ({ browser }) => {
  const [maker, reader, editor, host] = [await person(browser, "appeals"), await person(browser, "reader"),
    await reviewer(browser), await admin(browser)];
  const post = (p: typeof maker, path: string, data: object) => p.page.request.post(`/api/v1${path}`, { data });
  const { id } = await (await post(maker, "/challenges/36/comments", { body: "My template is free to print" })).json();
  const { receipt } = await (await post(reader, "/reports", { kind: "comment", target: id, reason: "Advert" })).json();
  await post(editor, `/review/reports/${receipt}`, { action: "uphold", note: "Looks like an advert." });

  await maker.page.goto("/me");
  await maker.page.getByRole("link", { name: /was taken down.*You can appeal/ }).click();
  const box = maker.page.locator("#removals");
  await expect(box.getByText("Looks like an advert.")).toBeVisible();
  await expect(box.getByText(reader.handle)).toHaveCount(0);
  await box.getByLabel(/Think this is wrong/).fill("It costs nothing and I made it myself.");
  await box.getByRole("button", { name: "Send appeal" }).click();
  await expect(box.getByText("Appeal waiting")).toBeVisible();
  await expect(box.getByRole("button", { name: "Send appeal" })).toHaveCount(0);

  await host.page.goto("/review");
  await host.page.getByRole("tab", { name: /Reports/ }).click();
  const card = host.page.locator(".desk-card", { hasText: "It costs nothing" });
  await expect(card.getByText(`First decided by @${editor.handle}`)).toBeVisible();
  await card.getByLabel("Answer to the maker (required)").fill("You are right, sorry.");
  await card.getByRole("button", { name: "Put it back" }).click();
  await expect(card).toHaveCount(0);
  await maker.page.goto("/me");
  await expect(box.getByText("Put back")).toBeVisible();
  await expect(box.getByText("You are right, sorry.")).toBeVisible();
  await maker.page.goto("/c/36/discuss");
  await expect(maker.page.getByText("My template is free to print")).toBeVisible();
  await Promise.all([maker, reader, editor, host].map((p) => p.context.close()));
});

test("roles: members are kept out of review, admins manage people", async ({ browser }) => {
  const maker = await person(browser, "member");
  await maker.page.goto("/review");
  await expect(maker.page.getByRole("heading", { name: "Reviewers only" })).toBeVisible();
  expect((await maker.context.request.get("/api/v1/review/queue")).status()).toBe(403);

  const host = await admin(browser);
  await host.page.goto("/review");
  await host.page.getByRole("tab", { name: "People" }).click();
  await host.page.getByLabel(`Role for ${maker.handle}`).selectOption("reviewer");
  await maker.page.reload();
  await expect(maker.page.getByRole("heading", { name: "Queue" })).toBeVisible();
  const row = host.page.locator("tr").filter({ hasText: `@${maker.handle}` });
  await row.getByRole("button", { name: "Suspend" }).click();
  await expect(row.getByRole("button", { name: "Reinstate" })).toBeVisible();
  await maker.page.reload();
  await expect(maker.page.getByRole("heading", { name: "Reviewers only" })).toBeVisible();   // session ended
  await Promise.all([maker, host].map((p) => p.context.close()));
});

test("sign in, wrong password, sign out", async ({ browser, page }) => {
  const maker = await person(browser, "returning");
  await page.goto("/me");
  await expect(page).toHaveURL(/\/login\?next=(%2F|\/)me/);
  await page.getByLabel("Email").fill(maker.email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await maker.page.goto("/me");
  await maker.page.getByRole("button", { name: "Sign out" }).click();
  await expect(maker.page).toHaveURL(/\/$/);
  await expect(maker.page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await maker.context.close();
});
