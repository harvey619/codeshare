import { test, expect, type Page } from "@playwright/test";

// The AI is faked here, so these never spend the daily allowance.
async function openWithFakeAi(page: Page, reply: (body: Record<string, string>) => { status?: number; body: string }) {
  const sent: Record<string, string>[] = [];
  await page.route("**/api/rooms/*/explain", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const r = reply(body);
    await route.fulfill({ status: r.status ?? 200, contentType: r.status ? "application/json" : "text/plain", body: r.body });
  });
  await page.goto(`/e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await expect(page.locator(".status")).toHaveText("live");
  await page.locator(".cm-content").click();
  await page.keyboard.insertText("let total = 0;");
  return sent;
}

test("ask a question about the code, then a follow-up", async ({ page }) => {
  const sent = await openWithFakeAi(page, (b) => ({ body: b.question ? `Answer to ${b.question}` : "It sets a total. The *first* line, 2 * 3 * 4." }));
  await page.getByRole("button", { name: "Explain", exact: true }).first().click();
  await expect(page.locator(".explain")).toContainText("It sets a total.");
  await expect(page.locator(".explain em")).toHaveText(["first"]);

  const box = page.getByLabel("Ask about this code");
  await box.fill("why zero?");
  await box.press("Enter");
  await expect(page.locator(".explain")).toContainText("Answer to why zero?");
  await expect(page.locator(".explain")).toContainText("It sets a total.");
  await expect(box).toHaveValue("");
  // The question is at the top of the panel, with its answer under it.
  const top = (sel: string) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().top);
  expect((await top(".explain-q")) - (await top(".explain"))).toBeLessThan(40);
  await expect(box).toBeFocused();
  expect(sent[1]).toMatchObject({ code: "let total = 0;", question: "why zero?" });
  expect(sent[1].previous).toContain("It sets a total.");

  await box.fill("and then?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator(".explain")).toContainText("Answer to and then?");
  expect(sent[2].previous).toContain("why zero?");

  // Explain starts over.
  await page.getByRole("button", { name: "Explain", exact: true }).first().click();
  await expect(page.locator(".explain")).not.toContainText("why zero?");
});

test("a failed question stays in the box, and earlier answers stay on screen", async ({ page }) => {
  await openWithFakeAi(page, (b) =>
    b.question ? { status: 429, body: JSON.stringify({ error: "Explain is busy" }) } : { body: "It sets a total." });
  await page.getByRole("button", { name: "Explain", exact: true }).first().click();
  await expect(page.locator(".explain")).toContainText("It sets a total.");
  const box = page.getByLabel("Ask about this code");
  await box.fill("why zero?");
  await box.press("Enter");
  await expect(page.locator(".explain")).toContainText("Explain is busy");
  await expect(page.locator(".explain")).toContainText("It sets a total.");
  await expect(box).toHaveValue("why zero?");
});

test("the server refuses a very long question", async ({ request }) => {
  const res = await request.post("/api/rooms/e2e-long-question/explain", { data: { code: "x", question: "y".repeat(501) } });
  expect(res.status()).toBe(413);
});
