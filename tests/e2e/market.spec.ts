import { expect, test } from "@playwright/test";
test("catalogue search and event details", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Tickets belong to fans." }),
  ).toBeVisible();
  await expect(page.getByText("Midnight Frequency").first()).toBeVisible();
  await page
    .getByRole("textbox", { name: "Search events" })
    .fill("Midnight Frequency");
  await page
    .locator(".eventBody")
    .filter({ hasText: "Midnight Frequency" })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Midnight Frequency" }),
  ).toBeVisible();
  await expect(page.getByText(/Original price/)).toBeVisible();
});

test("sandbox sign-in opens the dashboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("dialog", { name: "Enter the sandbox" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "buyer account" }).click();
  await page.getByRole("button", { name: "Buyer" }).click();
  await page.getByRole("button", { name: "My dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
