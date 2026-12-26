import { expect, test } from "@playwright/test";
import { injectionCase, plainCase, ringCase } from "./fixtures";

const NOT_FOUND = /no sheet at this address/i;

test.describe("case file", () => {
  test("shows the score, the scenarios and the claim facts for a claim", async ({ page }) => {
    await page.goto(`/case/${plainCase.id}`);
    await expect(page.getByRole("heading", { level: 1, name: plainCase.id })).toBeVisible();
    await expect(page.getByTestId("case-probability")).toContainText("%");
    for (const section of ["Scenarios", "Score and what-if", "Investigator", "Claim facts", "Narrative and documents", "STATS19 checks", "Sanctions screening"]) {
      await expect(page.getByRole("heading", { level: 2, name: section })).toBeVisible();
    }
    await expect(page.getByText(plainCase.claimant.name).first()).toBeVisible();
  });

  test("the ring section appears only for a claim in a ring and links to the explorer", async ({ page }) => {
    await page.goto(`/case/${ringCase.id}`);
    await expect(page.getByRole("img", { name: new RegExp(`Link graph of ${ringCase.ringId}`) })).toBeVisible();
    await page.getByRole("link", { name: new RegExp(`Open ${ringCase.ringId} in the Network sheet`) }).click();
    await expect(page).toHaveURL(new RegExp(`/network\\?ring=${ringCase.ringId}`));

    await page.goto(`/case/${plainCase.id}`);
    await expect(page.getByRole("heading", { level: 2, name: "Ring" })).toHaveCount(0);
  });

  test("marks instruction-like sentences in untrusted text and says what that means", async ({ page }) => {
    await page.goto(`/case/${injectionCase.id}`);
    const marks = page.locator("article mark.flagged");
    expect(await marks.count()).toBeGreaterThan(0);
    await expect(page.getByRole("note")).toContainText("read like commands to an AI system");
    await expect(marks.first()).toContainText("Flagged as instruction-like text");
  });

  test("keeps the simulated ground truth hidden until it is asked for", async ({ page }) => {
    await page.goto(`/case/${plainCase.id}`);
    const reveal = page.getByLabel("Reveal simulated ground truth");
    await expect(reveal).not.toBeChecked();
    await expect(page.getByText("Injected fraud")).toHaveCount(0);
    await reveal.check();
    await expect(page.getByText("Injected fraud")).toBeVisible();
    await expect(page.getByText("Trap cohort")).toBeVisible();
    await reveal.uncheck();
    await expect(page.getByText("Injected fraud")).toHaveCount(0);
  });

  test("an unknown or malformed case id leads to the not-found page", async ({ page }) => {
    await page.goto("/case/CLM-999999");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(NOT_FOUND);
    await page.goto("/case/not-an-id");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(NOT_FOUND);
  });
});

test.describe("what-if panel", () => {
  test("re-scores edited inputs through the model and shows the change", async ({ page }) => {
    await page.goto(`/case/${ringCase.id}`);
    const first = page.getByRole("spinbutton").first();
    const baseline = Number(await first.inputValue());
    await first.fill(String(baseline + 5));
    await expect(page.getByText("Changed").first()).toBeVisible();
    await page.getByRole("button", { name: "Re-score with these values" }).click();
    await expect(page.getByRole("button", { name: "Reset" })).toBeEnabled();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByText("Changed", { exact: true })).toHaveCount(0);
  });
});

test.describe("investigator", () => {
  test("runs the playbook end to end: trace, grounded report, and a recorded decision", async ({ page }) => {
    await page.goto(`/case/${ringCase.id}`);
    await page.getByRole("button", { name: "Run investigation" }).click();

    const report = page.getByRole("article", { name: `Investigation report for ${ringCase.id}` });
    await expect(report).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("list", { name: "Investigation trace" })).toBeVisible();
    await expect(report.getByRole("list", { name: "Findings" }).getByRole("listitem").first()).toBeVisible();
    await report.getByRole("link", { name: /^Evidence E1, show in the trace/ }).first().click();
    await expect(page.locator("#evidence-E1")).toBeFocused();

    await page.getByRole("button", { name: "Approve recommendation" }).click();
    // Decisions now go to the review queue, which the server under test keeps.
    await expect(page.getByText(/^Saved to the review queue as FB-/)).toBeVisible();
    await expect(page.getByText(/ClaimScope has not paid, declined or referred anything/)).toBeVisible();
    await page.getByRole("button", { name: "Change decision" }).click();
    await expect(page.getByRole("button", { name: "Override with my own decision" })).toBeVisible();
  });
});
