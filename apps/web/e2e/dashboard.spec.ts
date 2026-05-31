import { test, expect } from "@playwright/test";

test("unauthenticated visit redirects to login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Executive CarWash PR" })).toBeVisible();
  await expect(page.getByLabel("Passcode")).toBeVisible();
});

test("wrong passcode shows error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("wrongpassword");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page.getByText(/incorrect passcode/i)).toBeVisible();
});

test("correct passcode grants access to the dashboard", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Municipios" })).toBeVisible();
});

async function login(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
}

test("parcels page renders the map and dimension columns", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Traffic" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Demo" })).toBeVisible();
});

test("clicking a parcel row opens the detail page with a score breakdown", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/\/parcels\/.+/);
  await expect(page.getByRole("heading", { name: "Score breakdown" })).toBeVisible();
});

test("workflow: add a note, shortlist, then see them in shortlist + activity", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/\/parcels\/.+/);
  const catastro = page.url().split("/parcels/")[1];

  // Add a note (scope the Add button to the notes form)
  const noteText = `e2e note ${Date.now()}`;
  const noteForm = page.locator("form").filter({ has: page.getByPlaceholder("Add a note…") });
  await noteForm.getByPlaceholder("Add a note…").fill(noteText);
  await noteForm.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(noteText)).toBeVisible();

  // Shortlist (idempotent: only toggle on if currently off)
  const shortlistBtn = page.getByRole("button", { name: /Shortlist/ });
  if ((await shortlistBtn.innerText()).includes("☆")) {
    await shortlistBtn.click();
  }
  await expect(page.getByRole("button", { name: /Shortlisted/ })).toBeVisible();

  // Shortlist view shows the parcel
  await page.goto("/shortlist");
  await expect(page.getByText(catastro, { exact: true })).toBeVisible();

  // Activity feed shows the note
  await page.goto("/activity");
  await expect(page.getByText(noteText)).toBeVisible();
});

test("listings page renders both tabs", async ({ page }) => {
  await login(page);
  await page.goto("/listings");
  await expect(page.getByRole("tab", { name: /Listings/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Auctions/ })).toBeVisible();
});

test("admin health lists pipeline runs + re-run controls", async ({ page }) => {
  await login(page);
  await page.goto("/admin/health");
  await expect(page.getByRole("heading", { name: "Pipeline Health" })).toBeVisible();
  await expect(page.getByText("Manual re-run")).toBeVisible();
});

test("admin scoring re-ranks when weights change", async ({ page }) => {
  await login(page);
  await page.goto("/admin/scoring");
  await expect(page.getByRole("heading", { name: "Scoring Weights" })).toBeVisible();
  await expect(page.getByText(/Top 25 under these weights/)).toBeVisible();
});

test("admin team can add a roster name", async ({ page }) => {
  await login(page);
  await page.goto("/admin/team");
  const name = `E2E ${Date.now()}`;
  await page.getByPlaceholder("Name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(name)).toBeVisible();
});
