import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const page = await browser.newPage();
page.setDefaultTimeout(9000);
page.on("pageerror", (e) => console.warn(e.message));
try {
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:3000");
  await page.getByText("Try the demo").click();
  await page.getByLabel("Message Genie").fill("South Indian");
  await page.getByLabel("Message Genie").press("Enter");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.getByText("Add more dishes", { exact: true }).click();
  await page
    .locator(".dishList")
    .getByRole("button", { name: "Add", exact: true })
    .first()
    .click();
  await page.getByText(/View cart · 2 dishes/).click();
  assert.equal(await page.locator(".modal .item").count(), 2);
  await page.locator(".modal button").first().click();
  await page.getByText("Group cart ↗").click();
  const url = await page.locator(".modal input").inputValue();
  const friend = await browser.newPage();
  await friend.goto(url);
  await friend.getByText("Try the demo").click();
  await friend.locator(".modal button").nth(1).click();
  await friend.getByText(/Guest .* added/).waitFor();
  await page.getByText(/Guest .* added/).waitFor();
  await friend.close();
  await page.locator(".modal button").first().click();
  await page.getByText("Preview order", { exact: true }).click();
  await page.getByText("Yes, confirm").click();
  await page.waitForFunction(
    () =>
      document.body.innerText.includes("Cancel order") ||
      document.body.innerText.includes("once more?"),
  );
  if (await page.getByText("Yes, confirm").isVisible())
    await page.getByText("Yes, confirm").click();
  await page.getByText("Cancel order", { exact: true }).click();
  await page.getByText("CANCELLED", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 812 });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  console.log(
    "Fresh browser demo, recommendation, checkout, cancellation and mobile width passed",
  );
} catch (e) {
  console.log(await page.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
}
