import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const base = process.env.BASE_URL;
if (!base) throw Error("Set BASE_URL for the hosted smoke test");
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(13000);
page.on("response", (r) => {
  if (r.url().includes("/api/"))
    console.log(r.status(), new URL(r.url()).pathname.split("/")[2]);
});
try {
  const health = await context.request.get(base + "/healthz");
  assert.equal((await health.json()).ready, true);
  await page.goto(base);
  await page.getByText("Try the demo").click();
  const input = page.getByLabel("Message Genie");
  await input.fill(
    "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian",
  );
  await input.press("Enter");
  await page.getByText("Yes, confirm").click();
  await page
    .locator(".tracking")
    .getByText("PLACED", { exact: true })
    .waitFor();
  await page.getByText("Track map").first().click();
  await page.locator(".homePin svg").waitFor();
  await page.locator(".modal button").first().click();
  await page.getByText("Cancel order", { exact: true }).click();
  await page.getByText("CANCELLED", { exact: true }).waitFor();
  console.log(
    "Fresh browser context passed health, demo login, chat, approval, tracking map and cancellation",
  );
} catch (error) {
  console.log((await page.locator("body").innerText()).slice(-700));
  throw error;
} finally {
  await browser.close();
}
