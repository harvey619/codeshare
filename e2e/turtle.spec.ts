import { test, expect, type Page } from "@playwright/test";

// Python's turtle, drawn in the browser. Pyodide comes from a CDN: allow retries.
test.describe.configure({ retries: 2 });

async function runPython(page: Page, code: string) {
  await page.locator(".py-editor .cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(code);
  await page.getByRole("button", { name: /Run/ }).click();
}

/** The colour of the finished drawing at turtle coordinates (x, y). */
function pixel(page: Page, x: number, y: number) {
  return page.evaluate(
    ([x, y]) => {
      const c = document.querySelector<HTMLCanvasElement>(".turtle-layer")!;
      const scale = c.width / 800;
      const d = c.getContext("2d")!.getImageData(Math.round((400 + x) * scale), Math.round((300 - y) * scale), 1, 1).data;
      return [d[0], d[1], d[2]];
    },
    [x, y],
  );
}

test("turtle draws a filled square like desktop Python", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/tools/python");
  await runPython(
    page,
    [
      "import turtle",
      "t = turtle.Turtle()",
      "t.speed(0)",
      't.color("red", "yellow")',
      "t.pensize(3)",
      "t.begin_fill()",
      "for _ in range(4):",
      "    t.forward(100)",
      "    t.left(90)",
      "t.end_fill()",
      "print(t.position(), t.heading())",
      "turtle.done()",
    ].join("\n"),
  );
  await expect(page.locator(".py-output .out")).toHaveText(["(0.00,0.00) 0.0"], { timeout: 180_000 });
  await expect(page.locator(".turtle-stage")).toBeVisible();
  await expect.poll(() => pixel(page, 50, 50)).toEqual([255, 255, 0]); // filled yellow
  await expect.poll(() => pixel(page, 50, 0)).toEqual([255, 0, 0]); // red outline
  await expect.poll(() => pixel(page, 150, 50)).toEqual([255, 255, 255]); // white outside
});

test("turtle animates at normal speed, module functions and star import work", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/tools/python");
  await runPython(
    page,
    [
      "from turtle import *",
      'bgcolor("black")',
      'color("cyan")',
      "pensize(4)",
      "for i in range(6):",
      "    forward(80)",
      "    right(60)",
      "hideturtle()",
      'print("done", round(xcor()), round(ycor()), isvisible())',
      "done()",
    ].join("\n"),
  );
  // Python finishes first; the drawing keeps animating and Stop stays until it ends.
  await expect(page.locator(".py-output .out")).toHaveText(["done 0 0 False"], { timeout: 180_000 });
  await expect(page.getByRole("button", { name: /Run/ })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => pixel(page, 40, 0)).toEqual([0, 255, 255]);
  await expect.poll(() => pixel(page, 0, 40)).toEqual([0, 0, 0]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
});

/** Click the drawing at turtle coordinates (x, y). */
async function clickAt(page: Page, x: number, y: number) {
  const box = (await page.locator(".turtle-layer").last().boundingBox())!;
  const scale = Math.min(box.width / 800, box.height / 600);
  const left = box.x + (box.width - 800 * scale) / 2;
  const top = box.y + (box.height - 600 * scale) / 2;
  await page.mouse.click(left + (400 + x) * scale, top + (300 - y) * scale);
}

test("keys, clicks and timers keep working after mainloop(), until Stop", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/tools/python");
  await runPython(
    page,
    [
      "import turtle",
      "t = turtle.Turtle()",
      "t.speed(0)",
      "t.pensize(3)",
      "def up():",
      "    t.setheading(90)",
      "    t.forward(50)",
      '    print("up", t.ycor())',
      "def click(x, y):",
      "    t.goto(x, y)",
      '    print("click", round(x), round(y))',
      "s = turtle.Screen()",
      's.onkey(up, "Up")',
      "s.onscreenclick(click)",
      "s.listen()",
      's.ontimer(lambda: print("timer"), 100)',
      "turtle.mainloop()",
    ].join("\n"),
  );
  const out = page.locator(".py-output .out");
  await expect(out).toHaveText(["timer"], { timeout: 180_000 });
  await expect(page.getByRole("button", { name: /Stop/ })).toBeVisible(); // still listening
  await expect(page.locator(".turtle-stage")).toBeFocused(); // listen() gave it the keyboard
  await page.keyboard.press("ArrowUp");
  await expect(out).toHaveText(["timer", "up 50.0"]);
  await clickAt(page, 100, -50);
  await expect(out).toHaveText(["timer", "up 50.0", "click 100 -50"]);
  await expect.poll(() => pixel(page, 50, 0)).toEqual([0, 0, 0]); // the line from (0, 50) to the click

  // Stop ends it without reloading Python: the next run starts straight away.
  await page.getByRole("button", { name: /Stop/ }).click();
  await expect(page.getByRole("button", { name: /Run/ })).toBeVisible();
  await runPython(page, 'print("again")');
  await expect(out).toHaveText(["again"], { timeout: 5_000 });
});

test("a game loop with tracer(0) and update() reacts to key presses", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/tools/python");
  await runPython(
    page,
    [
      "import turtle",
      "wn = turtle.Screen()",
      "wn.tracer(0)",
      "p = turtle.Turtle()",
      'p.shape("square")',
      "p.penup()",
      "score = 0",
      "def hit():",
      "    global score",
      "    score += 1",
      'wn.onkeypress(hit, "space")',
      "wn.listen()",
      "while score < 3:",
      "    p.setx(p.xcor() + 1)",
      "    wn.update()",
      'print("score", score)',
    ].join("\n"),
  );
  await expect(page.locator(".turtle-stage")).toBeFocused({ timeout: 180_000 });
  for (let i = 0; i < 3; i++) await page.keyboard.press("Space");
  await expect(page.locator(".py-output .out")).toHaveText(["score 3"]);
});

test("playground: code beside output, Tab keys, remembered code", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/tools/python");
  const editor = (await page.locator(".py-editor").boundingBox())!;
  const output = (await page.locator(".py-output").boundingBox())!;
  expect(output.x).toBeGreaterThan(editor.x + editor.width - 1); // output on the right
  expect(editor.height).toBeGreaterThan(450);

  await page.locator(".py-editor .cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("if True:\nx = 1");
  await page.keyboard.press("Home");
  await page.keyboard.press("Tab");
  await expect(page.locator(".py-editor .cm-line").nth(1)).toHaveText("    x = 1");
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(".py-editor .cm-line").nth(1)).toHaveText("x = 1");

  await page.reload();
  await expect(page.locator(".py-editor .cm-line").nth(1)).toHaveText("x = 1");
});

test("every turtle example runs without errors", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/tools/python");
  const { PY_EXAMPLES } = await import("../src/tools/pyExamples");
  page.on("dialog", (d) => d.accept());
  for (const ex of PY_EXAMPLES.filter((e) => e.group !== "Basics")) {
    await page.getByRole("button", { name: /Examples/ }).click();
    await page.getByRole("group", { name: "Examples" }).getByRole("button", { name: ex.name }).click();
    await expect(page.locator(".py-editor .cm-content")).toContainText(ex.code.split("\n")[0]);
    await page.getByRole("button", { name: /Run/ }).click();
    await expect(page.locator(".turtle-stage")).toBeVisible({ timeout: 180_000 });
    await page.waitForTimeout(800);
    // Play a little: click the drawing, then keys (Snake heads up into the food).
    await page.locator(".turtle-stage").click();
    for (const key of ["ArrowUp", "w", "Space", "ArrowRight"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(500);
    }
    await expect(page.locator(".py-output"), ex.name).not.toContainText(/Error|Traceback/);
    const stop = page.getByRole("button", { name: /Stop/ });
    if (await stop.isVisible()) await stop.click();
    await expect(page.getByRole("button", { name: /Run/ })).toBeVisible({ timeout: 10_000 });
  }
});

test("running again straight after Stop doesn't kill the new Pygame run", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/tools/python");
  await runPython(
    page,
    [
      "import pygame",
      "pygame.init()",
      "pygame.display.set_mode((200, 200))",
      "clock = pygame.time.Clock()",
      'print("started")',
      "running = True",
      "while running:",
      "    for event in pygame.event.get():",
      "        if event.type == pygame.QUIT: running = False",
      "    pygame.display.flip()",
      "    clock.tick(30)",
    ].join("\n"),
  );
  await expect(page.locator(".py-output .out")).toContainText(["started"], { timeout: 60_000 });
  // Press Run the moment it comes back, faster than a person or a test runner could.
  await page.evaluate(async () => {
    const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(label));
    button("Stop")!.click();
    while (!button("Run")) await new Promise((r) => setTimeout(r, 1));
    button("Run")!.click();
  });
  await expect(page.locator(".py-output .out")).toContainText(["started"]);
  await page.waitForTimeout(1000);
  await expect(page.getByRole("button", { name: /Stop/ })).toBeVisible();
  await expect(page.locator(".py-output")).not.toContainText("Stopped.");
});

test("playground: drag the divider, open the cheat sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/tools/python");
  await page.evaluate(() => localStorage.removeItem("tools.python.split"));
  await page.reload();
  const width = async () => (await page.locator(".py-editor").boundingBox())!.width;
  const before = await width();
  const bar = (await page.getByRole("separator", { name: /Resize/ }).boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + 300, bar.y + bar.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await width()).toBeGreaterThan(before + 200);
  await page.reload(); // the size is remembered
  expect(await width()).toBeGreaterThan(before + 200);
  await page.getByRole("separator", { name: /Resize/ }).dblclick();
  expect(Math.abs((await width()) - before)).toBeLessThan(5);

  await page.getByRole("button", { name: /Cheat sheet/ }).click();
  const sheet = page.getByRole("complementary", { name: "Cheat sheet" });
  await expect(sheet).toContainText("for i in range(5):");
  await sheet.getByRole("tab", { name: "Turtle" }).click();
  await expect(sheet).toContainText("t.forward(100)");
  await sheet.getByRole("tab", { name: "Pygame" }).click();
  await expect(sheet).toContainText("pygame.display.set_mode");
  await sheet.getByRole("button", { name: "Close cheat sheet" }).click();
  await expect(sheet).toBeHidden();
});

test("playground: multi-file import, pygame image asset and username/PIN cloud sync", async ({ browser }) => {
  test.setTimeout(240_000);
  const user = `stu${Date.now().toString(36).slice(-6)}`;
  const ctxA = await browser.newContext();
  const pageA = await ctxA.newPage();
  await pageA.goto("/tools/python");

  // Add a second Python module via tab + upload a PNG sprite asset.
  pageA.once("dialog", (d) => d.accept("helpers.py"));
  await pageA.getByRole("button", { name: "New file" }).click();
  await pageA.locator(".py-editor .cm-content").click();
  await pageA.keyboard.insertText('SCORE_BOOST = 7\n');

  const pngBase64 = await pageA.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 24;
    c.height = 16;
    const x = c.getContext("2d")!;
    x.fillStyle = "#7c5cff";
    x.fillRect(0, 0, 24, 16);
    return c.toDataURL("image/png").split(",")[1];
  });
  await pageA.locator('.py-tool input[type="file"]').setInputFiles({
    name: "hero.png",
    mimeType: "image/png",
    buffer: Buffer.from(pngBase64, "base64"),
  });
  await expect(pageA.locator(".py-asset-chip", { hasText: "hero.png" })).toBeVisible();

  // Write a Pygame program in main.py that imports helpers.py, scales hero.png as a full background, and loads music.
  await pageA.getByRole("tab", { name: "main.py" }).click();
  await pageA.locator(".py-editor .cm-content").click();
  await pageA.keyboard.press("ControlOrMeta+a");
  await pageA.keyboard.insertText(
    [
      "import pygame, helpers",
      "pygame.init()",
      "screen = pygame.display.set_mode((200, 120))",
      'bg = pygame.image.load("images/hero.png")',
      "orig = bg.get_size()",
      "bg = pygame.transform.scale(bg, (200, 120))",
      "screen.blit(bg, (0, 0))",
      "pygame.display.flip()",
      'print("SPRITE", orig, helpers.SCORE_BOOST)',
      "pygame.quit()",
    ].join("\n"),
  );

  await pageA.getByRole("button", { name: /Run/ }).click();
  await expect(pageA.locator(".pg-stage")).toBeVisible({ timeout: 180_000 });
  await expect(pageA.locator(".py-output")).toContainText("SPRITE (24, 16) 7", { timeout: 30_000 });
  await expect(pageA.locator(".py-output")).not.toContainText(/Error|Traceback/);
  // Verify the scaled purple (#7c5cff -> rgb 124, 92, 255) background actually painted onto the canvas.
  await expect
    .poll(async () =>
      pageA.locator(".pg-stage canvas").evaluate((c: HTMLCanvasElement) => {
        const px = c.getContext("2d")!.getImageData(150, 80, 1, 1).data;
        return [px[0], px[1], px[2]];
      }),
    )
    .toEqual([124, 92, 255]);

  // Save to cloud with username + PIN.
  await pageA.getByRole("button", { name: /Sign in/ }).click();
  await pageA.getByLabel("Username").fill(user);
  await pageA.getByLabel(/PIN/).fill("4321");
  await pageA.getByRole("button", { name: "Open & sync" }).click();
  await expect(pageA.getByRole("button", { name: new RegExp(`Save \\(${user}\\)`) })).toBeVisible({ timeout: 10_000 });

  // Open a completely fresh browser context (another computer): wrong PIN refused, right PIN loads everything.
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  await pageB.goto("/tools/python");
  await pageB.getByRole("button", { name: /Sign in/ }).click();
  await pageB.getByLabel("Username").fill(user);
  await pageB.getByLabel(/PIN/).fill("9999");
  await pageB.getByRole("button", { name: "Open & sync" }).click();
  await expect(pageB.getByRole("alert")).toContainText("Wrong PIN");

  await pageB.getByLabel(/PIN/).fill("4321");
  await pageB.getByRole("button", { name: "Open & sync" }).click();
  await expect(pageB.getByRole("tab", { name: "helpers.py" })).toBeVisible({ timeout: 10_000 });
  await expect(pageB.locator(".py-asset-chip", { hasText: "hero.png" })).toBeVisible();
  await expect(pageB.locator(".py-editor .cm-content")).toContainText("SCORE_BOOST");
});
