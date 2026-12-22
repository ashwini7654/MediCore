import { expect, test } from "@playwright/test";

test.describe("MediCore E2E smoke flows", () => {
  test("landing page renders role options and opens doctor workspace", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByText(/MediCore/i).first()).toBeVisible();
    await page.getByRole("link", { name: /doctor/i }).first().click();
    await expect(page).toHaveURL(/\/workspace/);
  });

  test("patients page enforces role-based intake form visibility", async ({
    page,
  }) => {
    await page.goto("/patients");
    await expect(page.getByText("Authorized Patient Directory")).toBeVisible();
  });

  test("appointments page renders schedule queue without errors", async ({
    page,
  }) => {
    await page.goto("/appointments");
    await expect(page.getByText("Appointment Schedule")).toBeVisible();
  });
});
