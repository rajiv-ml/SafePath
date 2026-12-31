import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch(
  process.env.CHROME_TEST ? { channel: "chrome" } : {},
);
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(5000);
  await p.clock.install();
  await p.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/reports")
      return route.fulfill({
        json: [
          {
            id: 1,
            location: "Sample Street",
            description: "Temporary test",
            status: "resolved",
            actions: [],
            at: "2026-01-01",
          },
        ],
      });
    if (path === "/api/reports/1")
      return route.fulfill({
        json: { events: [{ status: "resolved", at: "2026-01-01" }] },
      });
    if (!["/", "/console.js", "/console.css"].includes(path))
      return route.abort();
    return route.fulfill({
      path:
        "backend/operator_ui/" + (path === "/" ? "index.html" : path.slice(1)),
    });
  });
  await p.goto("http://127.0.0.1:8010/");
  await p.fill("#code", "test-only");
  await p.click("#unlock button");
  await p.locator("#detail h2").waitFor();
  await p.clock.fastForward(14 * 60000);
  assert(await p.isVisible("#workspace"));
  await p.fill("#search", "Sample");
  await p.clock.fastForward(2 * 60000);
  assert(await p.isVisible("#workspace"));
  await p.clock.fastForward(14 * 60000);
  assert(await p.isVisible("#code"));
  assert.equal(await p.inputValue("#search"), "");
  assert.equal(await p.textContent("#detail"), "");
  assert.equal(await p.textContent("#list"), "");
  console.log("Idle reset and lock passed");
} finally {
  await browser.close();
}
