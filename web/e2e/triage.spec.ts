import { expect, test } from "@playwright/test";
import { criticalTestCount, testSplitCount, testSplitIds } from "./fixtures";

test.describe("triage queue", () => {
  test("lists the first page of the test split, riskiest first", async ({ page }) => {
    await page.goto("/triage");
    const rows = page.getByRole("region", { name: "Ranked claims" }).locator("tbody tr");
    await expect(rows).toHaveCount(Math.min(50, testSplitCount));
    await expect(rows.first().locator("td").first()).toHaveText("1");
    await expect(page.getByRole("status")).toContainText(`of ${testSplitCount} claims`);
  });

  test("a band filter is kept in the URL, narrows the list and can be removed from its chip", async ({ page }) => {
    await page.goto("/triage");
    await page.getByRole("combobox", { name: "Risk band" }).selectOption("critical");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/band=critical/);
    await expect(page.getByRole("status")).toContainText(`of ${criticalTestCount} claims`);
    await expect(page.getByRole("list", { name: "Active filters" })).toContainText("Critical");

    await page.getByRole("link", { name: /^Remove filter .*Critical/ }).click();
    await expect(page).not.toHaveURL(/band=/);
    await expect(page.getByRole("status")).toContainText(`of ${testSplitCount} claims`);
  });

  test("sorting by expected loss orders the column and marks the header", async ({ page }) => {
    await page.goto("/triage");
    await page.getByRole("link", { name: "Expected loss, sort descending" }).click();
    await expect(page).toHaveURL(/sort=expected_loss/);
    await expect(page.getByRole("columnheader", { name: /Expected loss/ })).toHaveAttribute("aria-sort", "descending");
    const cells = await page.locator("tbody tr td:nth-child(7)").allTextContents();
    const pounds = cells.map((text) => Number(text.replace(/[^0-9.]/g, "")));
    expect(pounds).toEqual([...pounds].sort((a, b) => b - a));
  });

  test("search finds a claim by id and the link opens its case file", async ({ page }) => {
    const target = testSplitIds[3];
    await page.goto("/triage");
    await page.getByLabel("Search").fill(target);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/q=CLM-/);
    expect(new URL(page.url()).search).not.toContain("band=");
    await page.getByRole("link", { name: target, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/case/${target}$`));
    await expect(page.getByRole("heading", { level: 1, name: target })).toBeVisible();
  });

  test("pages forward with real links", async ({ page }) => {
    test.skip(testSplitCount <= 50, "the fixture test split fits on one page");
    await page.goto("/triage");
    await page.getByRole("link", { name: "Next page" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole("navigation", { name: "Pagination" })).toContainText("Page 2 of");
  });

  test("an impossible combination shows an empty state with a way out", async ({ page }) => {
    await page.goto("/triage?band=low&conformal=flag&scenario=early_claim&ring=1");
    await expect(page.getByText("Nothing matches that combination")).toBeVisible();
    await page.getByRole("link", { name: "Reset filters" }).click();
    await expect(page).toHaveURL(/\/triage$/);
  });
});
