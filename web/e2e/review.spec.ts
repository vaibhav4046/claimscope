import { expect, test } from "@playwright/test";
import { plainCase } from "./fixtures";
import { expectNoAxeViolations } from "./support";

/** The feedback loop in the browser. The server under test keeps a queue (playwright.config.ts). */
test("a finding marked wrong reaches the review queue and can be accepted", async ({ page }) => {
  await page.goto(`/case/${plainCase.id}`);
  await page.getByRole("button", { name: "Run investigation" }).click();
  const findings = page.getByRole("list", { name: "Findings" });
  await findings.getByRole("button", { name: "Mark wrong" }).first().click();
  await page.getByRole("button", { name: "Send correction" }).click();
  await expect(page.getByText("Say what is wrong, so a reviewer can act on it.")).toBeVisible();
  await page.getByLabel("What is wrong with this finding?").fill("The reviewer should check this.");
  await page.getByRole("button", { name: "Send correction" }).click();
  await expect(findings.getByText("Correction sent. It is in the review queue.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto("/review");
  await expect(page.getByText("The reviewer should check this.").first()).toBeVisible();
  await page.getByRole("button", { name: /^Accept FB-/ }).first().click();
  await expect(page.getByText("Accepted", { exact: true }).first()).toBeVisible();
  await expectNoAxeViolations(page);
});
