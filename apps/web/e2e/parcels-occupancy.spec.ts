import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
}

test("occupancy legend block and hide-developed filter exist", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  // Legend block is unique via its occupancy item label (avoids clashing with the table column header).
  await expect(page.getByText("Developed (has buildings)")).toBeVisible();
  const sidebar = page.getByRole("complementary", { name: "Parcel filters" });
  await sidebar.getByText("Hide developed parcels").click();
  await sidebar.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/hideDeveloped=1/);
});

test("parcel detail shows an occupancy card", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/\/parcels\/.+/);
  await expect(page.getByRole("heading", { name: "Occupancy" })).toBeVisible();
});
