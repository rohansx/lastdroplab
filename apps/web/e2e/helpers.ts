import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

// Generated per run by playwright.config.ts, never stored: these accounts only exist in the throwaway database.
const password = process.env.LDL_E2E_PASSWORD!;
let counter = 0;

export type Person = { page: Page; context: BrowserContext; handle: string; email: string; id: string };

/** A new browser profile signed in as a fresh member (or as the admin when email is the admin address). */
export async function person(browser: Browser, name: string, email?: string): Promise<Person> {
  const context = await browser.newContext();
  const handle = email ? name : `${name}${Date.now() % 100000}${counter++}`;
  const address = email ?? `${handle}@e2e.test`;
  const made = await context.request.post("/api/v1/auth/signup", { data: { email: address, handle, password } });
  let id: string;
  if (made.status() === 409) {
    const login = await context.request.post("/api/v1/auth/login", { data: { email: address, password } });
    expect(login.ok(), "admin can sign back in within one run").toBeTruthy();
    id = (await login.json()).id;
  } else {
    expect(made.status()).toBe(201);
    id = (await made.json()).id;
  }
  return { page: await context.newPage(), context, handle, email: address, id };
}

export const admin = (browser: Browser) => person(browser, "host", "host@e2e.test");

export async function reviewer(browser: Browser): Promise<Person> {
  const host = await admin(browser);
  const editor = await person(browser, "editor");
  const ok = await host.context.request.patch(`/api/v1/review/users/${editor.id}`, { data: { role: "reviewer" } });
  expect(ok.ok()).toBeTruthy();
  await host.context.close();
  return editor;
}

/** Fill the sign-up form in the UI, for tests about the sign-in journey itself. */
export async function signUpInUi(page: Page, name: string) {
  const handle = `${name}${Date.now() % 100000}${counter++}`;
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Handle").fill(handle);
  await page.getByLabel("Email").fill(`${handle}@e2e.test`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /Create account/ }).click();
  return handle;
}

/** A tiny valid PNG to use as evidence. */
export const evidence = {
  name: "towels.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFUlEQVR4nGN8+PYbAzbAhFV00EoAACqpAtT9A7xcAAAAAElFTkSuQmCC",
    "base64",
  ),
};

/** A real one-second MP4, made with the same tool the server uses to clean videos. */
export function clip(): typeof evidence {
  const file = join(mkdtempSync(join(tmpdir(), "ldl-clip-")), "clip.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=64x48:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  return { name: "repeat.mp4", mimeType: "video/mp4", buffer: readFileSync(file) };
}

export const GOLDEN: [number, number][] = [[12, 7], [10, 8], [11, 6]];

/** Open a folded part of the page, if it is there and still closed. */
export async function unfold(page: Page, name: RegExp) {
  const fold = page.locator("details", { has: page.locator("summary", { hasText: name }) }).last();
  if (await fold.count() && !(await fold.evaluate((d: HTMLDetailsElement) => d.open))) await fold.locator("> summary").click();
}

/** Enter paired readings on the Test station and post them. */
export async function postRun(page: Page, challenge: string, pairs = GOLDEN, query = "", proof: typeof evidence = evidence) {
  await page.goto(`/c/${challenge}/test${query}`);
  await expect(page.getByLabel("Trial 1 baseline")).toBeAttached();
  await unfold(page, /I tried it for real/);
  for (const [i, [baseline, variant]] of pairs.entries()) {
    await page.getByLabel(`Trial ${i + 1} baseline`).fill(String(baseline));
    await page.getByLabel(`Trial ${i + 1} your design`).fill(String(variant));
  }
  await page.locator('input[type="file"]').setInputFiles(proof);
  await page.getByLabel("Notes").fill("Weighed towels on a 0.1 g scale. Flow held at 4 l/min.");
  await page.getByRole("button", { name: /Post (result|repeat)/ }).click();
  await expect(page).toHaveURL(/\/results\?run=/);
  return new URL(page.url()).searchParams.get("run")!;
}

export async function accept(editor: Person, challenge: string) {
  await editor.page.goto("/review");
  await editor.page.getByRole("tab", { name: /Runs/ }).click();
  const card = editor.page.locator(".post").filter({ has: editor.page.locator(`a[href^="/c/${challenge}/results"]`) }).first();
  await card.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(card).toHaveCount(0);
}
