import { test, expect, type Page } from "@playwright/test";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";

const newRoom = () => `/e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function openRoom(page: Page, room: string) {
  await page.goto(room);
  await expect(page.locator(".status")).toHaveText("live");
}

async function type(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.insertText(text);
}

// Answers the next prompt() dialog (file names are asked with prompt).
function answer(page: Page, text: string) {
  page.once("dialog", (d) => d.accept(text));
}

test("files: add, switch, rename via language, shared with others", async ({ browser }) => {
  const room = newRoom();
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await openRoom(a, room);
  await openRoom(b, room);
  await expect(a.locator(".tab-name")).toHaveText(["notes.md"]);

  await type(a, "first file");
  answer(a, "notes.py");
  await a.getByRole("button", { name: "New file" }).click();
  await expect(a.locator(".tab.active .tab-name")).toHaveText("notes.py");
  await expect(a.getByLabel("Language")).toHaveValue("Python");
  await type(a, "second file");

  await expect(b.locator(".tab-name")).toHaveText(["notes.md", "notes.py"]);
  await expect(b.locator(".cm-content")).toContainText("first file");
  await b.getByRole("tab", { name: "notes.py" }).click();
  await expect(b.locator(".cm-content")).toContainText("second file");
  await expect(b.locator(".cm-content")).not.toContainText("first file");

  await b.getByLabel("Language").selectOption("CSS");
  await expect(a.locator(".tab-name")).toHaveText(["notes.md", "notes.css"]);
});

test("run JavaScript: output, prompt input, errors and stop", async ({ page }) => {
  await openRoom(page, newRoom());
  await type(page, 'const name = prompt("name?");\nconsole.log("hi " + name);\nconsole.log({ a: 1 });\nnope();');
  await page.getByLabel("Language").selectOption("JavaScript");
  await page.getByRole("button", { name: /Run/ }).click();
  await page.getByLabel("Answers").fill("Ana");
  await page.getByRole("button", { name: /Run/ }).click();
  await expect(page.locator(".out").first()).toHaveText("hi Ana");
  await expect(page.locator(".out.error")).toContainText("nope is not defined");

  // An infinite loop must not freeze the page, and Stop must end it.
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("while (true) {}");
  await page.getByRole("button", { name: /Run/ }).click();
  await page.getByRole("button", { name: /Stop/ }).click();
  await expect(page.getByText("Stopped.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Run/ })).toBeVisible();
});

test("run HTML with the room's CSS and JS files", async ({ page }) => {
  await openRoom(page, newRoom());
  await page.getByLabel("Language").selectOption("HTML");
  await expect(page.locator(".tab-name")).toHaveText(["notes.html"]);
  await type(page, '<link rel="stylesheet" href="style.css"><h1 id="t">Hello</h1><script src="app.js"></script>');
  answer(page, "style.css");
  await page.getByRole("button", { name: "New file" }).click();
  await type(page, "h1 { color: rgb(255, 0, 0); }");
  answer(page, "app.js");
  await page.getByRole("button", { name: "New file" }).click();
  await type(page, 'document.getElementById("t").textContent += " class"; console.log("ran");');

  await page.getByRole("tab", { name: "notes.html" }).click();
  await page.getByRole("button", { name: /Run/ }).click();
  const h1 = page.frameLocator('iframe[title="Page preview"]').locator("h1");
  await expect(h1).toHaveText("Hello class");
  await expect(h1).toHaveCSS("color", "rgb(255, 0, 0)");
  await page.getByRole("button", { name: /^Output/ }).click();
  await expect(page.locator(".out")).toHaveText(["ran"]);
});

// Pyodide comes from a CDN, so a slow network can stall this: allow retries.
test.describe("python", () => {
  test.describe.configure({ retries: 2 });
  test("run Python", async ({ page }) => {
    test.setTimeout(240_000); // first run downloads Pyodide (about 10 MB)
    await openRoom(page, newRoom());
    await page.getByLabel("Language").selectOption("Python");
    await type(page, 'print("start")\nname = input("Name? ")\nage = int(input("Age? "))\nprint("hi", name, age + 1)\n1/0');
    await page.getByRole("button", { name: /Run/ }).click();
    // The program pauses at each input() and waits for an answer typed into the output.
    const ask = page.getByLabel("Program input");
    await expect(ask).toBeVisible({ timeout: 150_000 });
    await expect(page.locator(".out.ask")).toContainText("Name?");
    await expect(page.locator(".out").first()).toHaveText("start");
    await ask.fill("Ben");
    await ask.press("Enter");
    await expect(page.locator(".out.ask")).toContainText("Age?");
    await ask.fill("12");
    await ask.press("Enter");
    await expect(page.locator(".out.input")).toHaveText(["Name? Ben", "Age? 12"]);
    await expect(page.locator(".out.log").last()).toHaveText("hi Ben 13");
    await expect(page.locator(".out.error")).toContainText("ZeroDivisionError");
  });

  test("turtle drawing in a room, with input() before drawing", async ({ page }) => {
    test.setTimeout(240_000);
    await openRoom(page, newRoom());
    await page.getByLabel("Language").selectOption("Python");
    await type(
      page,
      [
        "import turtle",
        "t = turtle.Turtle()",
        't.shape("turtle")',
        't.color("green")',
        "t.pensize(3)",
        'sides = int(input("Sides? "))',
        "for _ in range(sides):",
        "    t.forward(80)",
        "    t.left(360 / sides)",
        "t.penup()",
        "t.goto(-150, -120)",
        "t.pendown()",
        "t.circle(40)",
        't.dot(20, "blue")',
        't.write("Hello turtle", font=("Arial", 16, "bold"))',
        "t.stamp()",
        "t.goto(150, -120)",
        'print("drew", sides)',
      ].join("\n"),
    );
    await page.getByRole("button", { name: /Run/ }).click();
    const ask = page.getByLabel("Program input");
    await expect(ask).toBeVisible({ timeout: 150_000 });
    await ask.fill("5");
    await ask.press("Enter");
    await expect(page.locator(".out.log")).toHaveText(["drew 5"]);
    await expect(page.locator(".turtle-stage")).toBeVisible();
    // While it draws, Run turns into Stop; then it's back.
    await expect(page.getByRole("button", { name: /Stop/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Run/ })).toBeVisible({ timeout: 30_000 });
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  });
});

test("history: restore brings back wiped code", async ({ page, request }) => {
  const room = newRoom();
  await openRoom(page, room);
  await type(page, "precious work");
  // The server saves a few seconds after an edit; the first save makes the first history entry.
  await expect
    .poll(async () => (await (await request.get(`/api/rooms${room}/history`)).json()).length, { timeout: 30_000 })
    .toBeGreaterThan(0);

  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect(page.locator(".cm-content")).not.toContainText("precious");

  await page.getByRole("button", { name: "History" }).click();
  await page.locator(".history-item").last().click();
  await expect(page.locator(".history-preview")).toContainText("precious work");
  const checkpoint = `/api/rooms${room}/history`;
  await page.route(checkpoint, (route) => route.fulfill({ status: 429 }));
  await page.getByRole("button", { name: "Restore this version" }).click();
  await expect(page.getByRole("alert")).toContainText("Wait a minute");
  await expect(page.locator(".cm-content")).not.toContainText("precious work");
  await page.unroute(checkpoint);
  await page.route(checkpoint, (route) => route.abort());
  await page.getByRole("button", { name: "Retry restore" }).click();
  await expect(page.getByRole("alert")).toContainText("Check your connection");
  await expect(page.locator(".cm-content")).not.toContainText("precious work");
  await page.unroute(checkpoint);
  await page.getByRole("button", { name: "Retry restore" }).click();
  await expect(page.locator(".cm-content")).toContainText("precious work");
});

test("phone room keeps sharing, preview and status visible and returns from tools", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const room = newRoom();
  await openRoom(page, room);
  await expect(page.getByRole("button", { name: /Preview/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "History" })).toBeHidden();
  await expect(page.locator(".sidebar")).toBeHidden();
  const editor = await page.locator(".editor").boundingBox();
  expect(editor!.height).toBeGreaterThan(650);
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("button", { name: "Can edit" }).click();
  await expect(page.getByRole("status")).toHaveText("Edit link copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("button", { name: "History" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Add files/ })).toBeVisible();
  await page.getByRole("link", { name: "Tools" }).click();
  await page.getByRole("link", { name: /QR code/ }).click();
  await page.reload();
  await page.getByRole("link", { name: "Back to class" }).click();
  await expect(page).toHaveURL(room);
  await expect(page.locator(".cm-content")).toHaveAttribute("contenteditable", "true");
});

test("view-only sharing and tools preserve the view-only destination", async ({ page, context }) => {
  const room = newRoom();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openRoom(page, room);
  await page.getByRole("button", { name: "Share" }).click();
  const response = page.waitForResponse((r) => r.url().endsWith("/view-link"));
  await page.getByRole("button", { name: "Can view" }).click();
  test.skip((await response).status() === 503, "view links require VIEW_KEY");
  await expect(page.getByRole("status")).toHaveText("View-only link copied.");
  const viewUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(viewUrl).pathname).toMatch(/^\/view\//);
  await page.goto(viewUrl);
  await page.getByRole("link", { name: "Tools" }).click();
  await page.getByRole("link", { name: "Back to class" }).click();
  await expect(page).toHaveURL(viewUrl);
  await expect(page.locator(".cm-content")).toHaveAttribute("contenteditable", "false");
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("button", { name: "Can edit" })).toHaveCount(0);
  await page.getByRole("button", { name: "Can view" }).click();
  await expect(page.getByRole("status")).toHaveText("View-only link copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
});

test("view-only link: sees edits live but cannot change anything", async ({ browser, request, baseURL }) => {
  const room = newRoom();
  const a = await (await browser.newContext()).newPage();
  await openRoom(a, room);
  await type(a, "teacher code");

  const link = await request.get(`/api/rooms${room}/view-link`);
  test.skip(link.status() === 503, "VIEW_KEY secret is not set on this deployment");
  const { token } = await link.json();
  expect(token).not.toContain(room.slice(1));
  const v = await (await browser.newContext()).newPage();
  await v.goto(`/view/${token}`);
  await expect(v.locator(".status")).toHaveText("live");
  await expect(v.locator(".cm-content")).toContainText("teacher code");
  await expect(v.locator("span.chip")).toHaveText("View only");
  await expect(v.getByRole("button", { name: "New file" })).toHaveCount(0);
  await expect(v.locator(".cm-content")).toHaveAttribute("contenteditable", "false");

  await type(a, " more");
  await expect(v.locator(".cm-content")).toContainText("teacher code more");

  // Even a hand-made client can't write through the view socket: the server drops its edits.
  const host = new URL(baseURL!).host;
  const rogueDoc = new Y.Doc();
  const rogue = new YProvider(host, token, rogueDoc, { party: "view" });
  await expect.poll(() => rogueDoc.getText("code").toString(), { timeout: 10_000 }).toContain("teacher code more");
  rogueDoc.getText("code").insert(0, "HACKED ");
  // A real editor's change arrives; the rogue one never does.
  await type(a, " end");
  await expect(v.locator(".cm-content")).toContainText("more end");
  await expect(a.locator(".cm-content")).not.toContainText("HACKED");
  await expect(v.locator(".cm-content")).not.toContainText("HACKED");
  rogue.destroy();

  expect((await request.post(`/api/view/${token}/files`, { data: "x" })).status()).toBe(404);
  expect((await request.get("/parties/view/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).status()).toBe(404);
});

test("text zoom, raise hand and follow", async ({ browser }) => {
  const room = newRoom();
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await openRoom(a, room);
  await openRoom(b, room);

  const size = () => a.locator(".cm-content").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const before = await size();
  await a.getByRole("button", { name: "Bigger text" }).click();
  expect(await size()).toBe(before + 2);
  await a.reload();
  await expect(a.locator(".status")).toHaveText("live");
  expect(await size()).toBe(before + 2);

  await a.getByRole("button", { name: "Raise hand" }).click();
  await expect(b.locator("li.person").first()).toContainText("✋");

  // B follows A: when A opens another file, B's screen switches too.
  answer(a, "second.js");
  await a.getByRole("button", { name: "New file" }).click();
  await type(a, "over here");
  await a.getByRole("tab", { name: "notes.md" }).click();
  await expect(b.locator(".tab.active .tab-name")).toHaveText("notes.md");
  await b.locator(".person-btn").first().click();
  await expect(b.getByText(/^Following/)).toBeVisible();
  await a.getByRole("tab", { name: "second.js" }).click();
  await expect(b.locator(".tab.active .tab-name")).toHaveText("second.js");
  await expect(b.locator(".cm-content")).toContainText("over here");
});

test("download gives the file its name, explain validates input", async ({ page, request }) => {
  const room = newRoom();
  await openRoom(page, room);
  await type(page, "let x = 1;");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("notes.md");

  const empty = await request.post(`/api/rooms${room}/explain`, { data: { code: "  " } });
  expect(empty.status()).toBe(400);
  const huge = await request.post(`/api/rooms${room}/explain`, { data: { code: "x".repeat(13_000) } });
  expect(huge.status()).toBe(413);
});

test("explain only works for people in the room", async ({ request }) => {
  const res = await request.post(`/api/rooms${newRoom()}/explain`, { data: { code: "let x = 1;" } });
  expect(res.status()).toBe(403);
  expect((await res.json()).error).toContain("Open the room");
});

test("the bare domain opens the shared 'now' room, as Markdown notes", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/now$/);
  await expect(page.locator(".room")).toHaveText("/now");
  await page.goto("/!!!");
  await expect(page).toHaveURL(/\/now$/);
});

test("Markdown notes: highlighted, and Preview shows them formatted", async ({ page }) => {
  await openRoom(page, newRoom());
  await expect(page.locator(".tab-name")).toHaveText(["notes.md"]);
  await expect(page.getByLabel("Language")).toHaveValue("Markdown");
  await type(page, "# Today\n\n- **loops**\n- lists");
  await page.getByRole("button", { name: "▶ Preview" }).click();
  const doc = page.frameLocator('iframe[title="Page preview"]');
  await expect(doc.locator("h1")).toHaveText("Today");
  await expect(doc.locator("li strong")).toHaveText("loops");
});

test("text can be made very large", async ({ page }) => {
  await openRoom(page, newRoom());
  const bigger = page.getByRole("button", { name: "Bigger text" });
  while (await bigger.isEnabled()) await bigger.click();
  const size = await page.locator(".cm-content").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBe(64);
  await page.evaluate(() => localStorage.removeItem("codeshare-font-size"));
});

// The editor box is stretched to fill the panel, so on a short file its height stays the same
// when the text grows. CodeMirror then has to be told to measure its lines again.
for (const [name, path] of [
  ["room", null],
  ["Python playground", "/tools/python"],
  ["C++ playground", "/tools/cpp"],
  ["Web playground", "/tools/web"],
] as const) {
  test(`line numbers stay beside their lines when the text size changes: ${name}`, async ({ page }) => {
    if (path) await page.goto(path);
    else await openRoom(page, newRoom());
    await page.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText(Array.from({ length: 15 }, (_, i) => `line ${i + 1}`).join("\n"));

    const drift = async () => {
      const line = await page.locator(".cm-line", { hasText: /^line 15$/ }).boundingBox();
      const number = await page.locator(".cm-lineNumbers .cm-gutterElement:visible", { hasText: /^15$/ }).last().boundingBox();
      return Math.abs(line!.y - number!.y);
    };
    await expect.poll(drift).toBeLessThan(2);
    for (const button of ["Bigger text", "Bigger text", "Smaller text"]) {
      await page.getByRole("button", { name: button }).click();
      await expect.poll(drift, { timeout: 3000 }).toBeLessThan(2);
    }
  });
}

test("zip export, follow-me presenter, clear hands, big URL, room switcher, themes and clickable md links", async ({ browser }) => {
  const room = newRoom();
  const a = await (await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  const b = await (await browser.newContext()).newPage();
  await openRoom(a, room);
  await openRoom(b, room);

  // Link line button was removed; Editor theme selector is present in live rooms.
  await expect(a.getByRole("button", { name: "Link line" })).toHaveCount(0);
  await a.getByLabel("Editor theme").selectOption("dracula");
  await expect
    .poll(() => a.locator(".editor .cm-editor").evaluate((el) => getComputedStyle(el).backgroundColor))
    .toBe("rgb(40, 42, 54)");

  // Clickable links in .md: both inline ↗ link in editor AND target=_blank link in Markdown Preview.
  await type(a, "Visit [Harveys](https://harveycodes.com/tools) or https://example.com/docs");
  await expect(a.locator('a.cm-link-open[href="https://harveycodes.com/tools"]')).toBeVisible();
  await expect(a.locator('a.cm-link-open[href="https://example.com/docs"]')).toBeVisible();
  await a.getByRole("button", { name: /Preview/ }).click();
  const previewLink = a.frameLocator('iframe[title="Page preview"]').locator('a[href="https://harveycodes.com/tools"]');
  await expect(previewLink).toHaveAttribute("target", "_blank");

  a.once("dialog", (d) => d.accept("extra.py"));
  await a.getByRole("button", { name: "New file" }).click();
  await expect(b.getByRole("tab", { name: "extra.py" })).toBeVisible({ timeout: 5000 });
  await type(a, "print('hi')\nprint('target')\nprint('end')");

  // Save .zip downloads a valid archive containing both files.
  const zipDownload = a.waitForEvent("download");
  await a.getByRole("button", { name: "Save .zip" }).click();
  const zipDl = await zipDownload;
  expect(zipDl.suggestedFilename()).toMatch(/\.zip$/);
  const { readFile } = await import("node:fs/promises");
  const zipBuf = await readFile((await zipDl.path())!);
  expect(zipBuf.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(zipBuf.toString("utf8")).toContain("extra.py");
  expect(zipBuf.toString("utf8")).toContain("notes.md");

  // Big URL overlay dynamically shows the current /room path + QR code + live people count.
  await a.getByRole("button", { name: /Big URL/ }).click();
  const bigDlg = a.getByRole("dialog", { name: "Big link display" });
  await expect(bigDlg).toBeVisible();
  await expect(bigDlg.locator(".big-url-path")).toHaveText(room);
  await expect(bigDlg.locator(".big-url-qr img")).toBeVisible();
  await expect(bigDlg).toContainText("2 people in room");
  await a.keyboard.press("Escape");
  await expect(bigDlg).toBeHidden();

  // Clickable room switcher opens when clicking the /room pill in the header.
  await a.locator("button.room").click();
  const swDlg = a.getByRole("dialog", { name: "Switch room" });
  await expect(swDlg).toBeVisible();
  await a.keyboard.press("Escape");
  await expect(swDlg).toBeHidden();

  // Raise hand + Clear hands lowers raised hands for everyone.
  await b.getByRole("button", { name: "Raise hand" }).click();
  await expect(a.locator(".people")).toContainText("✋", { timeout: 5000 });
  await a.getByRole("button", { name: "Clear hands" }).click();
  await expect(b.getByRole("button", { name: "Raise hand" })).toBeVisible({ timeout: 5000 });

  // Follow me shows a one-click Follow chip for others.
  await a.getByRole("button", { name: "Follow me" }).click();
  const followChip = b.locator(".chip.live-cta");
  await expect(followChip).toBeVisible({ timeout: 5000 });
  await followChip.click();
  await expect(b.locator(".toolbar")).toContainText("Following");
});

test("python playground syncs CodeMirror gutter when theme toggles", async ({ page }) => {
  await page.goto("/tools/python");
  await expect(page.locator(".cm-gutters")).toBeVisible();
  const before = await page.locator(".cm-gutters").evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.getByRole("button", { name: /Switch to (dark|light) mode/ }).click();
  await expect
    .poll(() => page.locator(".cm-gutters").evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe(before);
});

test("fork room copies all tabs into a new editable room", async ({ page }) => {
  const room = newRoom();
  await openRoom(page, room);
  await type(page, "starter lesson code");
  page.once("dialog", (d) => d.accept("extra.py"));
  await page.getByRole("button", { name: "New file" }).click();
  await type(page, "print('forked')");

  await page.getByRole("button", { name: "Make a copy" }).click();
  await expect(page).not.toHaveURL(new RegExp(`${room}$`), { timeout: 10_000 });
  await expect(page.locator(".status")).toHaveText("live");
  await expect(page.getByRole("tab", { name: "extra.py" })).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("starter lesson code");
});
