import { build, preview } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const { TEST_BUILD, TEST_ADMIN, TEST_CODE, VITE_API_URL } = process.env;
assert(TEST_BUILD && TEST_ADMIN && TEST_CODE && VITE_API_URL);
const config = { build: { outDir: TEST_BUILD }, logLevel: "error" };
await build(config);
const server = await preview({
  ...config,
  preview: { host: "127.0.0.1", port: 4173, strictPort: true, open: false },
});
const origin = "http://127.0.0.1:4173";
let browser;
try {
  browser = await chromium.launch(
    process.env.CHROME_TEST ? { channel: "chrome" } : {},
  );
  const errors = [];
  async function page(width) {
    const p = await browser.newPage({ viewport: { width, height: 850 } });
    p.setDefaultTimeout(7500);
    p.on("pageerror", (error) => errors.push(error.message));
    await p.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if ([origin, TEST_ADMIN, VITE_API_URL].includes(url.origin))
        return route.continue();
      if (url.href === "https://accounts.google.com/gsi/client")
        return route.fulfill({
          contentType: "application/javascript",
          body: `
window.google={accounts:{id:{
initialize(opts){this.opts=opts},
renderButton(root){const b=document.createElement("button"); b.textContent="Test sign-in";b.onclick=()=>this.opts.callback({credential:"test"});root.replaceChildren(b)}
}}}`,
        });
      return route.abort();
    });
    return p;
  }
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const visitor = await page(390);
  await visitor.goto(origin + "/pothole-detection");
  await visitor
    .getByLabel("Choose a road photo", { exact: true })
    .setInputFiles("public/road-puddle.png");
  await button(visitor, "Detect potholes").click();
  await visitor.getByRole("slider").waitFor();
  assert.equal(await visitor.locator(".pd-box").count(), 2);
  await visitor.getByRole("slider").press("ArrowRight");
  assert.equal(await visitor.locator(".pd-box").count(), 1);
  await button(visitor, "Report with this photo").click();
  const location = visitor.locator("#road-location");
  await location.fill("Private test location");
  assert.match(
    await visitor.locator(".rp-form textarea").inputValue(),
    /1 possible pothole/,
  );
  await button(visitor, "Submit report").click();
  const receipt = await visitor.locator(".rp-code code").innerText();
  assert.match(receipt, /^SP-/);
  await button(visitor, "Check status").click();
  await visitor.getByLabel("Status history").getByText("Submitted").waitFor();
  console.log("PASS guest detection, sensitivity, photo transfer and receipt");
  const operator = await page(1280);
  await operator.goto(TEST_ADMIN);
  operator.on("dialog", (dialog) => dialog.accept());
  await operator.fill("#code", TEST_CODE);
  await button(operator, "Open dashboard").click();
  // The console inserts the image before its authenticated photo request finishes.
  await operator.locator('#detail img[src^="blob:"]').evaluate((img) => img.decode());
  await operator.getByLabel("Verified potholes").fill("2");
  await button(operator, "Save assessment").click();
  await operator.getByText(/Review priority .*10\/100/).waitFor();
  await button(operator, "Start review").click();
  await button(operator, "Mark resolved").click();
  await operator.locator("#detail b").filter({ hasText: "Resolved" }).waitFor();
  await button(visitor, "Refresh status").click();
  await visitor.getByLabel("Status history").getByText("Resolved").waitFor();
  assert.equal(
    await visitor.getByLabel("Status history").locator("li").count(),
    3,
  );
  console.log(
    "PASS operator photo, priority, review, repair and resident timeline",
  );
  await visitor.goto(origin + "/account");
  await button(visitor, "Test sign-in").click();
  await visitor.getByText("Complaint history").waitFor();
  assert.equal(await visitor.getByText("Private test location").count(), 0);
  await visitor.getByRole("link", { name: "Report an issue" }).click();
  await location.fill("Resident test location");
  await visitor.locator(".rp-form textarea").fill("Test damage description");
  await visitor.getByLabel("Share this issue on the public dashboard").check();
  await visitor.locator(".rp-form select").selectOption("Bengaluru");
  await visitor
    .getByPlaceholder("Road name only, no personal details")
    .fill("Public test road");
  await button(visitor, "Submit report").click();
  await visitor.locator(".rp-success").waitFor();
  await visitor.goto(origin + "/account");
  await visitor.getByText(/Resident test location/).waitFor();
  await button(visitor, "Sign out").click();
  await button(visitor, "Test sign-in").waitFor();
  await visitor.reload();
  await button(visitor, "Test sign-in").waitFor();
  console.log("PASS account history, guest separation and sign-out");
  const other = await page(1280);
  await other.goto(origin + "/dashboard?source=public");
  await other.getByText("Public test road").click();
  await other.getByRole("heading", { name: "Public test road" }).waitFor();
  assert.doesNotMatch(
    await other.locator("body").innerText(),
    /Resident test location|Private test location|Test damage description/,
  );
  await other.goto(origin + "/dashboard?source=demo");
  for (const [city, n] of Object.entries({
    Delhi: 13,
    Mumbai: 11,
    Bengaluru: 12,
    Chennai: 10,
  })) {
    await button(other, city).click();
    await other.waitForFunction(
      (n) => document.querySelectorAll(".sp-pin").length === n,
      n,
    );
  }
  assert.deepEqual(errors, []);
  console.log("PASS public sharing and four-city map");
} finally {
  await browser?.close();
  server.httpServer.close();
}
