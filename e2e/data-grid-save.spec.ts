import { expect, type Page, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/data-grid-save");
  await expect(getCell(page, 1, "name")).toContainText("1");
});

test("undoes a failed save and retries it from the keyboard", async ({
  page,
}) => {
  const cell = getCell(page, 1, "name");
  const before = await cell.innerText();
  await page.getByRole("switch", { name: "Fail the next save" }).click();
  await cell.click();
  await page.keyboard.type("Rodney");
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText("Rodney");

  await expect(page.getByText("Couldn't save 1 change")).toBeVisible();
  await expect(cell).toHaveText(before);

  await page.keyboard.press("Alt+T");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Retry" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText("Rodney");
  await expect(page.getByText("All changes saved")).toBeVisible();
  await expect(cell).toHaveText("Rodney");
});

for (const columnId of ["name", "notes"]) {
  test(`keeps ${columnId} text being typed when its new row fails to save`, async ({
    page,
  }) => {
    await page.getByRole("switch", { name: "Fail the next save" }).click();
    await getCell(page, 1, "name").click();
    await page.keyboard.press("Shift+Enter");
    await expect(getCell(page, 2, "name")).toHaveText("");
    const cell = getCell(page, 2, columnId);
    await cell.click();
    await page.keyboard.type("Half typed");

    await expect(page.getByText("Couldn't save 1 change")).toBeVisible();
    await page.keyboard.type("x");
    await expect(cell).not.toHaveText("Half typed");
    await expect(page.locator("[data-slot=data-grid-cell]:focus")).toHaveCount(
      0,
    );
    await expect(getCell(page, 2, "name")).toHaveText("Baker wheels 2");
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(cell).toHaveText("Half typed");
    await expect(page.getByText("All changes saved")).toBeVisible();
    await expect(cell).toHaveText("Half typed");
  });
}

test("marks only the cell the server refused", async ({ page }) => {
  const cell = getCell(page, 1, "price");
  const before = await cell.innerText();
  await cell.click();
  await page.keyboard.type("900");
  await page.keyboard.press("Enter");
  await expect(cell).toHaveAttribute("aria-invalid", "true");
  await expect(cell).toContainText(before);
});

function getCell(page: Page, row: number, columnId: string) {
  return page.locator(
    `[data-slot=data-grid-body] [role=row][aria-rowindex='${row + 1}'] [data-slot=data-grid-cell][data-column-id='${columnId}']`,
  );
}
