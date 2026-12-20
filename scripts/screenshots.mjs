import { chromium } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
for (const [name, width, height] of [
  ["desktop", 1440, 1000],
  ["tablet", 768, 1024],
  ["mobile", 390, 844],
]) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  await page.goto(process.env.SCREENSHOT_BASE_URL || "http://localhost:3000");
  await page.locator(".event").first().waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.screenshot({
    path: "docs/screenshots/" + name + ".png",
    fullPage: true,
    animations: "disabled",
  });
  if (name === "desktop") {
    await page.screenshot({
      path: "docs/screenshots/overview.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.locator(".eventBody").first().click();
    await page.locator(".eventBody").first().waitFor({ state: "hidden" });
    await page.screenshot({
      path: "docs/screenshots/event-details.png",
      fullPage: true,
      animations: "disabled",
    });
  }
  await page.close();
}
await browser.close();
