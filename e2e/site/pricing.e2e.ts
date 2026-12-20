import { expect, test } from "@playwright/test";

import { LIST_PRICE_CENTS, TRIAL_DAYS, usd, yearlyPerMonthCents } from "@rally/rules/plans";

// The pricing section shows the plans from packages/rules (product.md 1.1 and 5.5): yearly first
// and chosen, monthly a tap away by mouse or keyboard, and the trial's length.

test("pricing matches the rules package, yearly first @s1.1", async ({ page }) => {
    await page.goto("/#pricing");
    const pricing = page.locator("#pricing");
    const pro = pricing.locator(".plan.pro");
    const shown = pro.locator(".price:visible");

    await expect(pro.getByRole("radio", { name: "Yearly" })).toBeChecked();
    await expect(shown).toHaveCount(1);
    await expect(shown).toContainText(usd(LIST_PRICE_CENTS.yearly));
    await expect(shown).toContainText(`about ${usd(yearlyPerMonthCents())} a month`);
    await expect(pro).toContainText(`${TRIAL_DAYS}-day free trial`);

    await pro.getByText("Monthly", { exact: true }).click();
    await expect(pro.getByRole("radio", { name: "Monthly" })).toBeChecked();
    await expect(shown).toHaveCount(1);
    await expect(shown).toContainText(usd(LIST_PRICE_CENTS.monthly));
    await expect(shown).toContainText("per month");

    await pro.getByRole("radio", { name: "Monthly" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(pro.getByRole("radio", { name: "Yearly" })).toBeChecked();
    await expect(shown).toContainText(usd(LIST_PRICE_CENTS.yearly));

    await expect(pricing.locator(".plan.free")).toContainText("$0");
});
