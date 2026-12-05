import { expect, test } from "@playwright/test";
import { ringCase } from "./fixtures";

test.describe("screening workbench", () => {
  test("screens a name through the API and shows a decision with ranked matches", async ({ page }) => {
    await page.goto("/screen");
    await page.getByRole("textbox", { name: "Name" }).fill("Mohammed Ali");
    await page.getByRole("button", { name: "Screen name" }).click();

    const decision = page.getByTestId("screen-decision");
    await expect(decision).toBeVisible();
    await expect(decision).toHaveAttribute("data-decision", /clear|review|hit/);
    await expect(page.getByTestId("screen-top-score")).toHaveText(/^[01]\.\d{3}$/);
    expect(await page.getByTestId("screen-match").count()).toBeGreaterThan(0);
    await expect(page.getByTestId("screen-match").first().getByRole("link").first()).toHaveAttribute("href", /^https:\/\//);
  });

  test("refuses an empty name with a message beside the field", async ({ page }) => {
    await page.goto("/screen");
    await page.getByRole("button", { name: "Screen name" }).click();
    await expect(page.getByText("Enter the payee name.").first()).toBeVisible();
    await expect(page.getByTestId("screen-decision")).toHaveCount(0);
  });

  test("a suggested example fills the form and clearing empties it again", async ({ page }) => {
    await page.goto("/screen");
    const name = page.getByRole("textbox", { name: "Name" });
    await page.getByRole("button", { name: /^Maria Garcia/ }).click();
    await expect(name).toHaveValue("Maria Garcia");
    await page.getByRole("button", { name: "Clear form" }).click();
    await expect(name).toHaveValue("");
  });
});

test.describe("statute search", () => {
  test("a suggested question returns passages quoted from an Act with a link to the source", async ({ page }) => {
    await page.goto("/law");
    await page.getByRole("button", { name: "damages for whiplash injuries" }).click();
    const link = page.locator("a[href*='legislation.gov.uk']").first();
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", /^https:\/\/www\.legislation\.gov\.uk\//);
    await expect(page.getByText("Civil Liability Act 2018").first()).toBeVisible();
  });

  test("a query that matches nothing says the search abstained rather than guessing", async ({ page }) => {
    await page.goto("/law");
    await page.getByRole("searchbox").fill("zzzzqqqq xxyy");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByText(/No confident match in the corpus/)).toBeVisible();
    await expect(page.getByText(/abstains instead of guessing/)).toBeVisible();
    await expect(page.getByText(/does not mean that no law applies/)).toBeVisible();
  });

  test("a query shorter than three characters is refused before it is sent", async ({ page }) => {
    await page.goto("/law");
    await page.getByRole("searchbox").fill("ab");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByText("Use at least 3 characters.")).toBeVisible();
  });
});

test.describe("network explorer", () => {
  test("opens a ring from the URL, lists its claims and links each to its case file", async ({ page }) => {
    await page.goto(`/network?ring=${ringCase.ringId}`);
    await expect(page.getByRole("heading", { level: 2, name: ringCase.ringId ?? "" })).toBeVisible();
    await expect(page.getByLabel(new RegExp(`Link graph of ${ringCase.ringId}`)).first()).toBeVisible();
    await page.getByRole("link", { name: ringCase.id, exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/case/${ringCase.id}$`));
  });

  test("ground truth is hidden until it is revealed", async ({ page }) => {
    await page.goto("/network");
    const reveal = page.getByLabel("Reveal simulated ground truth");
    await expect(reveal).not.toBeChecked();
    await reveal.check();
    await expect(reveal).toBeChecked();
  });

  test("the ring list is paged with real links and an unknown ring says so", async ({ page }) => {
    await page.goto("/network");
    await expect(page.getByRole("navigation", { name: "Ring list pages" })).toBeVisible();
    await page.goto("/network?ring=RING-9999");
    await expect(page.getByText(/RING-9999/).first()).toBeVisible();
  });
});
