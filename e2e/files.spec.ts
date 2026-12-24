import { test, expect } from "@playwright/test";

test("uploaded file appears for others and downloads intact", async ({ browser }) => {
  test.setTimeout(60_000); // a 3.2 MB upload over a real connection is slow on production
  const room = `/e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await a.goto(room);
  await b.goto(room);
  await expect(a.locator(".status")).toHaveText("live");
  await expect(b.locator(".status")).toHaveText("live");

  const bytes = Buffer.alloc(3_200_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 0xff;
  await a.locator('.sidebar input[type="file"]').setInputFiles({
    name: "notes.zip",
    mimeType: "application/zip",
    buffer: bytes,
  });

  const link = b.locator(".file", { hasText: "notes.zip" });
  await expect(link).toBeVisible({ timeout: 15_000 });

  const href = await link.getAttribute("href");
  const res = await b.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(res.headers()["content-disposition"]).toContain("notes.zip");
  expect(Buffer.compare(await res.body(), bytes)).toBe(0);

  // Removing the file deletes it for everyone and removes it from the server.
  a.once("dialog", (d) => d.accept());
  await a.getByRole("button", { name: "Remove notes.zip" }).click();
  await expect(b.locator(".file", { hasText: "notes.zip" })).toHaveCount(0, { timeout: 10_000 });
  expect((await b.request.get(href!)).status()).toBe(404);
});

test("files over 100 MB are refused", async ({ request }) => {
  const res = await request.post(`/api/rooms/e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}/files`, {
    data: Buffer.alloc(100_000_001, 1),
    headers: { "X-File-Name": "big.bin" },
  });
  expect(res.status()).toBe(413);
});

test("a big file (40 MB) uploads and downloads intact", async ({ request }) => {
  test.setTimeout(240_000);
  const room = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const bytes = Buffer.alloc(40_000_000);
  for (let i = 0; i < bytes.length; i += 4096) bytes[i] = (i / 4096) & 0xff;
  const up = await request.post(`/api/rooms/${room}/files`, { data: bytes, headers: { "X-File-Name": "big.zip" } });
  expect(up.status()).toBe(201);
  const { id, size } = await up.json();
  expect(size).toBe(bytes.length);
  const down = await request.get(`/api/rooms/${room}/files/${id}`);
  expect(down.status()).toBe(200);
  expect(down.headers()["content-length"]).toBe(String(bytes.length));
  expect(Buffer.compare(await down.body(), bytes)).toBe(0);
});
