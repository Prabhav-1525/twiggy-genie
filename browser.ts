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
  await page.getByTitle("Orders", { exact: true }).click();
  await page.getByText("Demo map", { exact: true }).click();
  await page.locator(".riderPin svg").waitFor();
  await page.getByText(/Road route via OSRM/).waitFor({ timeout: 12000 });
  const x = await page.locator(".riderPin").getAttribute("style");
  await page.waitForFunction(
    (old) => document.querySelector(".riderPin")?.getAttribute("style") !== old,
    x,
  );
  if (process.env.MAP_SCREENSHOT) {
    await page.waitForTimeout(2000);
    await page
      .locator(".mapDialog")
      .screenshot({ path: "../../work/tracking.png" });
    console.log(
      "Tiles",
      await page.locator(".leaflet-tile-loaded").count(),
      await page.locator(".delivery").innerText(),
    );
  }
  for (const city of [
    "Delhi",
    "Mumbai",
    "Chennai",
    "Pune",
    "Hyderabad",
    "Bengaluru",
  ]) {
    await page.getByLabel("Demo city").selectOption(city);
    await page
      .getByLabel("Delivery map in " + city)
      .locator(".shopPin svg")
      .waitFor();
    assert.equal(await page.locator(".mapPin").count(), 3);
  }
  await page.locator(".modal button").first().click();
  async function request(text: string) {
    await page.getByLabel("Message Genie").fill(text);
    await page.getByLabel("Message Genie").press("Enter");
  }
  // No microphone or system audio is accessed by this browser regression.
  await page.evaluate(() => {
    const w = window as any;
    w.SpeechRecognition = class {
      onresult: any;
      start() {
        this.onresult({ results: [[{ transcript: "Biryani for dinner" }]] });
      }
    };
    w.speechSynthesis.speak = (utterance: SpeechSynthesisUtterance) => {
      w.testSpoken = utterance.text;
    };
  });
  await page.getByTitle("Dictate").click();
  assert.equal(
    await page.getByLabel("Message Genie").inputValue(),
    "Biryani for dinner",
  );
  await page.getByLabel("Message Genie").press("Enter");
  await page.getByText(/No matching dish.*biryani/i).waitFor();
  assert.equal(await page.locator(".option").count(), 0);
  await page.getByTitle("Read aloud").first().click();
  assert.match(
    await page.evaluate(() => (window as any).testSpoken),
    /biryani/i,
  );
  await page.getByText("Show alternatives", { exact: true }).click();
  await page.getByText("These alternatives match your restrictions.").waitFor();
  assert((await page.locator(".option").count()) > 0);
  await request("Add Gulab Jamun");
  await page.getByText("No thanks").click();
  await page.getByText(/undid.*Gulab Jamun/i).waitFor();
  await page.getByText("Your cart is empty").waitFor();
  await page.getByLabel("Message Genie").fill("South Indian");
  await page.getByLabel("Message Genie").press("Enter");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.getByText("Add more dishes", { exact: true }).click();
  await page.locator(".modal select").selectOption("R007");
  await page
    .locator(".dishList")
    .getByText(/Gulab Jamun/)
    .first()
    .waitFor();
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
  await page.locator(".tracking").nth(1).waitFor();
  assert.equal(await page.locator(".tracking").count(), 2);
  await page.getByText("Cancel order", { exact: true }).first().click();
  await page.getByText("CANCELLED", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("Cancel order", { exact: true }).count(),
    1,
  );
  await page.getByText("Track map").first().click();
  await page.locator(".homePin svg").waitFor();
  await page.setViewportSize({ width: 390, height: 812 });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await page.locator(".modal button").first().click();
  await page.getByText("New chat", { exact: true }).click();
  await page.locator(".tracking").waitFor({ state: "detached" });
  await page.reload();
  await page.getByTitle("Orders", { exact: true }).click();
  assert.equal(await page.locator(".tracking").count(), 0);
  await page.getByText("Track map").first().click();
  await page.locator(".homePin svg").waitFor();
  await page.locator(".modal button").first().click();
  await page.getByTitle("Preferences").click();
  await page.getByText("Choose delivery pin").click();
  await page.locator(".pinPicker").click({ position: { x: 90, y: 80 } });
  await page.getByText("Reset to city centre").waitFor();
  const search = page.getByLabel("Search delivery location");
  await search.fill("Cubbon Park");
  await search.press("Enter");
  await page.getByText(/Pin moved to Cubbon Park/i).waitFor({ timeout: 12000 });
  const address = await page.locator("input[name=address]").inputValue();
  assert.match(address, /Cubbon Park/i);
  const coords = await page.getByText(/^12\.97\d+, 77\.59\d+/).innerText();
  await page.getByText("Save changes").click();
  await page.locator(".modal").waitFor({ state: "hidden" });
  await page.getByTitle("Preferences").click();
  await page.getByText("Reset to city centre").waitFor();
  assert.equal(await page.locator("input[name=address]").inputValue(), address);
  await page.getByText(coords, { exact: true }).waitFor();
  console.log("Address search and saved pin verified");
  await page.locator(".modal button").first().click();
  await request("Add Gulab Jamun");
  await page.getByText("Yes, confirm").click();
  await page.getByText("Track map").first().click();
  await page.getByText("Use road route").click();
  await page.getByText(/Road route via OSRM/).waitFor({ timeout: 12000 });
  assert.equal(
    await page
      .locator(".riderPin")
      .evaluate((el) => getComputedStyle(el).opacity),
    "1",
  );
  console.log("Custom road tracking and chat reset with Orders access passed");
  console.log(
    "Fresh browser demo, recommendation, checkout, cancellation and mobile width passed",
  );
} catch (e) {
  console.log(await page.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
}
