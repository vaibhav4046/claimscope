import { expect, test } from "@playwright/test";
import { fontsReady } from "./support";

test.describe("road data", () => {
  test("opens with the collision map, the claims-book disclosure and the live sanctions panel", async ({ page }) => {
    await page.goto("/context");
    await expect(page.getByRole("img", { name: /^Map of Great Britain drawn only from police-recorded collisions/ })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "The claims book is simulated" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: /Sanctions lists, as of this build/ })).toBeVisible();
    await expect(page.getByRole("img", { name: /^Heat grid of collisions by hour of day/ })).toBeVisible();
  });
});

test.describe("evals", () => {
  test("offers an in-page index to each of the four sections", async ({ page }) => {
    await page.goto("/evals");
    const index = page.getByRole("navigation", { name: "On this page" }).first();
    for (const section of ["Harness scorecard", "Model metrics", "AML screening", "Law retrieval"]) {
      await expect(page.getByRole("heading", { level: 2, name: section })).toBeVisible();
    }
    await expect(index).toBeVisible();
  });

  test("draws the model charts as labelled images with a table fallback", async ({ page }) => {
    await page.goto("/evals");
    await expect(page.getByRole("img", { name: /Precision against recall for each model/ })).toBeVisible();
    await expect(page.getByRole("img", { name: /Observed fraud rate against predicted probability/ })).toBeVisible();
    await expect(page.getByText("View the numbers as a table").first()).toBeVisible();
  });

  test("states the cost assumptions the net-saving curve rests on", async ({ page }) => {
    await page.goto("/evals");
    await expect(page.getByRole("complementary", { name: "Cost assumptions" })).toContainText("150");
  });
});

test.describe("method", () => {
  test("lists every data source with its licence and a link to the source", async ({ page }) => {
    await page.goto("/method");
    const table = page.getByRole("region", { name: "Data sources and licences" });
    await expect(table.getByRole("columnheader", { name: "Licence" })).toBeVisible();
    expect(await table.locator("tbody tr").count()).toBeGreaterThan(0);
    await expect(table.locator("tbody tr").first().getByRole("link")).toHaveAttribute("href", /^https?:\/\//);
  });

  test("says plainly what is real, what is simulated and what the investigator may not do", async ({ page }) => {
    await page.goto("/method");
    const real = page.getByRole("region", { name: "What is real and what is simulated" });
    await expect(real).toContainText("Police-recorded collisions");
    await expect(real).toContainText("Simulated");
    await expect(page.getByText("Deny is not available.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Honest limits" })).toBeVisible();
  });
});

test.describe("shell", () => {
  test("a missing page shows the designed not-found sheet with a way back", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/no sheet at this address/i);
    await page.getByRole("link", { name: /overview|home|back/i }).first().click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("the theme toggle switches and remembers the theme across a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await fontsReady(page);
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
  });

  test("the skip link moves focus to the main content", async ({ page }) => {
    await page.goto("/method");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: /skip to/i });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();
  });

  test("the mobile menu opens, lists every sheet and closes after navigating", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/");
    await page.getByRole("button", { name: "Sheets" }).click();
    const menu = page.getByRole("navigation", { name: "Sheets, small screens" });
    await expect(menu.getByRole("link")).toHaveCount(8);
    await menu.getByRole("link", { name: /Method/ }).click();
    await expect(page).toHaveURL(/\/method$/);
    await expect(menu.getByRole("link").first()).toBeHidden();
  });

  test("no page loads a script or request from another origin", async ({ page }) => {
    const foreign: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin !== new URL(page.url() === "about:blank" ? "http://127.0.0.1:3100" : page.url()).origin && url.protocol.startsWith("http")) foreign.push(request.url());
    });
    for (const path of ["/", "/triage", "/method", "/evals"]) await page.goto(path, { waitUntil: "networkidle" });
    expect(foreign).toEqual([]);
  });
});
