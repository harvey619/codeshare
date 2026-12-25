import { test, expect } from "@playwright/test";

const newRoom = () => `/e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

test("/about loads without opening a room", async ({ page }) => {
  const calls: string[] = [];
  page.on("websocket", (ws) => calls.push(new URL(ws.url()).pathname));
  page.on("request", (r) => calls.push(new URL(r.url()).pathname));
  await page.goto("/about");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Share a link, code together live.");
  await expect(page.getByText("Built by Harvey Singh")).toBeVisible();
  // The demo has finished typing, so anything it was going to open is open.
  await expect(page.getByLabel("Type with them")).toHaveValue("let's code together");
  await expect(page).toHaveURL(/\/about$/);
  expect(calls.filter((p) => /^\/(parties|api)\//.test(p))).toEqual([]);

  await expect(page.getByRole("link", { name: "See the tools" })).toHaveAttribute("href", "/tools");
  for (const url of ["https://github.com/harvey619/codeshare", "https://hk.harveycodes.com", "https://preface.harveycodes.com"]) {
    await expect(page.locator(`a[href="${url}"]`)).toBeVisible();
  }

  await page.goto("/About");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("Try it opens a new room, never /now", async ({ page }) => {
  await page.goto("/about");
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page).toHaveURL(/\/[a-z0-9]{6}$/);
  await expect(page.locator(".status")).toHaveText("live");
  const first = page.url();
  await page.goto("/about");
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page).toHaveURL(/\/[a-z0-9]{6}$/);
  expect(page.url()).not.toBe(first);
});

test("only the exact name about is reserved", async ({ page, request }) => {
  await page.goto("/about-me");
  await expect(page.locator(".status")).toHaveText("live");
  await expect(page.locator(".room")).toHaveText("/about-me");
  expect((await request.get("/parties/room/about")).status()).toBe(400);
});

test("rooms link to About from the phone More menu and don't load its code", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (r) => r.resourceType() === "script" && scripts.push(r.url()));
  await page.goto(newRoom());
  await expect(page.locator(".status")).toHaveText("live");
  expect(scripts.some((u) => /AboutPage|src\/about/.test(u))).toBe(false);
  const about = page.getByRole("link", { name: "About" });
  await expect(about).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(about).toBeHidden();
  await page.getByRole("button", { name: "More" }).click();
  await about.click();
  await expect(page).toHaveURL(/\/about$/);
  // Nothing scrolls sideways on a phone.
  expect(await page.locator(".page-scroll").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("visitors can type into the demo, and compare the two sync methods", async ({ page }) => {
  await page.goto("/about");
  const input = page.getByLabel("Type with them");
  await expect(input).toHaveValue("let's code together");
  await input.press("ControlOrMeta+a");
  await input.press("ArrowRight");
  await input.pressSequentially("!!");
  await expect(input).toHaveValue("let's code together!!");
  await expect(page.locator(".about-demo .kb-amber .kb-key")).toHaveCount(2);

  const screens = page.locator(".race figure");
  await page.getByRole("button", { name: "Last one wins" }).click();
  await expect(page.locator(".race-outcome")).toContainText("Now they disagree");
  await expect(screens.nth(0)).toHaveAttribute("data-text", "decode");
  await expect(screens.nth(1)).toHaveAttribute("data-text", "coder");
  await page.getByRole("button", { name: "Yjs" }).click();
  await expect(page.locator(".race-outcome")).toContainText("Both edits survive");
  await expect(screens.nth(0)).toHaveAttribute("data-text", "decoder");
  await expect(screens.nth(1)).toHaveAttribute("data-text", "decoder");
});

test("links have a title, description and share image", async ({ request }) => {
  const html = await (await request.get("/about")).text();
  expect(html).toContain('property="og:title"');
  expect(html).toContain('property="og:description"');
  expect(html).toContain('content="https://harveycodes.com/og.png"');
  const image = await request.get("/og.png");
  expect(image.headers()["content-type"]).toBe("image/png");
  const png = await image.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});
