import { expect, test, type APIRequestContext } from "@playwright/test";
import { person, signUpInUi } from "./helpers";

/** The newest emailed link of one kind for an address, read from the test-only outbox. */
async function emailedLink(request: APIRequestContext, to: string, kind: "verify" | "reset") {
  const outbox: { to: string; body: string }[] = await (await request.get("/api/v1/auth/test-outbox")).json();
  const mail = outbox.reverse().find((m) => m.to === to && m.body.includes(`/${kind}?token=`));
  expect(mail, `a ${kind} email for ${to}`).toBeTruthy();
  return new URL(mail!.body.match(/https?:\/\/\S+/)![0]);
}

test("a new maker confirms their email from the link they were sent", async ({ browser }) => {
  const maker = await person(browser, "newbie");
  await maker.page.goto("/me");
  await expect(maker.page.getByText("Confirm your email.")).toBeVisible();
  await maker.page.getByRole("button", { name: "Send the link again" }).click();
  await expect(maker.page.getByText("Sent. Check your inbox.")).toBeVisible();

  const link = await emailedLink(maker.context.request, maker.email, "verify");
  // Opened in a browser that is not signed in, the link asks for a sign-in rather than confirming anything.
  const stranger = await browser.newContext();
  const elsewhere = await stranger.newPage();
  await elsewhere.goto(link.pathname + link.search);
  await expect(elsewhere).toHaveURL(/\/login\?next=/);
  await expect(elsewhere.getByText("Sign in to finish what you started.")).toBeVisible();
  await stranger.close();
  await maker.page.goto(link.pathname + link.search);
  await expect(maker.page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  await maker.page.getByRole("link", { name: "My notebook" }).last().click();
  await expect(maker.page.getByRole("heading", { name: "My notebook" })).toBeVisible();
  await expect(maker.page.getByText("Confirm your email.")).toHaveCount(0);

  await maker.page.goto(link.pathname + link.search);          // the link works once
  await expect(maker.page.getByRole("heading", { name: "That link did not work" })).toBeVisible();
  await maker.context.close();
});

test("a forgotten password is reset by email and the old one stops working", async ({ browser, page }) => {
  const maker = await person(browser, "forgetful");
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page).toHaveURL(/\/reset$/);
  await page.waitForLoadState("networkidle");                  // the dev server compiles this page on first visit
  await page.getByLabel("Email").fill(maker.email);
  await page.getByRole("button", { name: /Email me a link/ }).click();
  await expect(page.locator("p[role=status]")).toContainText("If that address has an account");
  expect(page.url()).not.toContain(maker.email);               // the address never lands in the URL

  const link = await emailedLink(page.request, maker.email, "reset");
  await page.goto(link.pathname + link.search);
  await page.getByLabel("New password").fill("a brand new horse");
  await page.getByRole("button", { name: /Save password/ }).click();
  await expect(page.locator("p[role=status]")).toContainText("every other device has been signed out");

  await maker.page.goto("/me");                                // the session from before the reset is gone
  await expect(maker.page).toHaveURL(/\/login/);
  await page.getByRole("link", { name: /Sign in/ }).last().click();
  await page.getByLabel("Email").fill(maker.email);
  await page.getByLabel("Password").fill(process.env.LDL_E2E_PASSWORD!);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await page.getByLabel("Password").fill("a brand new horse");
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByRole("link", { name: "My notebook" })).toBeVisible();
  await maker.context.close();
});

test("unseen updates arrive as one email, and its link stops the emails in one click", async ({ browser, page: stranger }) => {
  const maker = await person(browser, "digest");
  const link = await emailedLink(maker.context.request, maker.email, "verify");
  await maker.page.goto(link.pathname + link.search);          // only confirmed addresses get mail
  await expect(maker.page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();

  // Something worth an update: someone replies to the maker's comment.
  const said = await maker.context.request.post("/api/v1/challenges/37/comments", { data: { body: "Has anyone tried a wider rim?" } });
  const friend = await person(browser, "friend");
  const reply = await friend.context.request.post("/api/v1/challenges/37/comments",
    { data: { body: "Yes, it helped a little.", parent_id: (await said.json()).id } });
  expect(reply.status()).toBe(201);

  await maker.context.request.post("/api/v1/auth/test-digest");
  const outbox: { to: string; subject: string; body: string }[] = await (await maker.context.request.get("/api/v1/auth/test-outbox")).json();
  const letter = outbox.reverse().find((m) => m.to === maker.email && m.body.includes("/unsubscribe?token="));
  expect(letter, "a digest email").toBeTruthy();
  expect(letter!.subject).toMatch(/new update/);
  expect(letter!.body).toContain(`@${friend.handle}`);

  await maker.page.goto("/me");
  const toggle = maker.page.getByLabel(/Email me updates/);
  await expect(toggle).toBeChecked();
  const stop = new URL(letter!.body.match(/https?:\/\/\S+\/unsubscribe\S+/)![0]);
  await stranger.goto(stop.pathname + stop.search);            // works without signing in
  await expect(stranger.getByRole("heading", { name: "Emails stopped" })).toBeVisible();
  await maker.page.reload();
  await expect(toggle).not.toBeChecked();
  await Promise.all([                                          // and can be turned back on
    maker.page.waitForResponse((r) => r.url().endsWith("/auth/me") && r.request().method() === "PATCH"),
    toggle.check(),
  ]);
  await maker.page.reload();
  await expect(toggle).toBeChecked();
  await Promise.all([maker, friend].map((p) => p.context.close()));
});

test("a maker's shared link tells them when a friend joins through it", async ({ browser, page: friend }) => {
  const sharer = await person(browser, "sharer");
  await sharer.context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await sharer.page.goto("/c/38");
  await sharer.page.getByRole("button", { name: /Share$/ }).first().click();
  const copied: string = await sharer.page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`/c/38?from=${sharer.handle}`);

  const link = new URL(copied.match(/https?:\/\/\S+/)![0]);
  await friend.goto(link.pathname + link.search);
  await expect(friend.getByRole("heading", { name: /./ }).first()).toBeVisible();
  await friend.goto("/login");                                 // later, from a different page
  const joined = await signUpInUi(friend, "invited");
  await expect(friend.getByRole("link", { name: /My notebook/ })).toBeVisible();
  // The thank-you waits until the newcomer confirms their address.
  const confirm = await emailedLink(friend.request, `${joined}@e2e.test`, "verify");
  await friend.goto(confirm.pathname + confirm.search);
  await expect(friend.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  expect(await friend.evaluate(() => localStorage.getItem("ldl.from"))).toBeNull();   // one sign-up per link

  await sharer.page.goto("/me");
  await expect(sharer.page.getByText(`@${joined} joined from your link.`)).toBeVisible();
  await expect(sharer.page.getByText("1 maker joined from your links")).toBeVisible();
  await sharer.context.close();
});

test("with an identity provider, sign-in goes straight to its page and only a problem stops here", async ({ page }) => {
  await page.route("**/api/v1/auth/methods", (route) => route.fulfill({ json: { oidc: true, providers: ["google"] } }));
  await page.route("**/api/v1/auth/oidc/start?*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>The provider's page</h1>" }));
  await page.goto("/how");
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "The provider's page" })).toBeVisible();
  await page.goBack();                                         // Back leaves sign-in instead of bouncing into it again
  await expect(page).toHaveURL(/\/how$/);

  await page.goto("/login?next=/me");
  await expect(page).toHaveURL(/oidc\/start\?next=%2Fme$/);
  await page.goto("/login?problem=taken");
  await expect(page.getByText("That email already belongs to a different sign-in here.")).toBeVisible();
  await page.getByRole("button", { name: /Try again/ }).click();
  await expect(page.getByRole("heading", { name: "The provider's page" })).toBeVisible();
});
