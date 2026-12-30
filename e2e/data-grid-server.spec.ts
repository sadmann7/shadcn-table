import { expect, type Page, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/data-grid-server");
  await expect(bodyRow(page, 1)).toBeVisible({ timeout: 15_000 });
});

test("loads more rows on scroll and again after a failure", async ({
  page,
}) => {
  const grid = page.getByRole("grid", { name: "People" });
  await expect(grid).toHaveAttribute("aria-rowcount", "12001");
  await setDelay(page, 250);

  await scrollToEnd(page);
  await expect(page.getByText("Loading more rows")).toBeVisible();
  await expect(bodyRow(page, 300)).toBeAttached();

  await page.getByRole("switch", { name: "Fail the next load" }).click();
  await scrollToEnd(page);
  await expect(grid.getByText("Couldn't load more rows")).toBeVisible();

  await grid.getByRole("button", { name: "Retry" }).click();
  await expect(bodyRow(page, 500)).toBeAttached();
  await expect(grid.getByText("Couldn't load more rows")).toBeHidden();
});

test("people can scroll past the last row and stay there as rows arrive", async ({
  page,
}) => {
  const grid = page.getByRole("grid", { name: "People" });
  await setDelay(page, 1000);
  await scrollToEnd(page);
  await expect(bodyRow(page, 300)).toHaveCount(0);
  const scrollTop = await grid.evaluate((element) => element.scrollTop);

  await expect(bodyRow(page, 300)).toBeInViewport();
  expect(await grid.evaluate((element) => element.scrollTop)).toBe(scrollTop);
});

test("a failure shows where people scrolled to", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 720 });
  const grid = page.getByRole("grid", { name: "People" });
  await page.getByRole("switch", { name: "Fail the next load" }).click();
  await scrollToEnd(page);
  await grid.evaluate((element) => element.scrollBy({ left: 1000 }));
  const retry = grid.getByRole("button", { name: "Retry" });
  await expect(retry).toBeInViewport({ ratio: 1 });

  await retry.click();
  await expect(bodyRow(page, 300)).toBeInViewport();
});

test("Tab goes from the placeholders to the last loaded row", async ({
  page,
}) => {
  await setDelay(page, 3000);
  await scrollToEnd(page);
  await page.getByRole("switch", { name: "Fail the next load" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(bodyRow(page, 200).locator(":focus")).toBeInViewport();
});

test("the keyboard stops at the last loaded row", async ({ page }) => {
  await setDelay(page, 3000);
  await bodyRow(page, 1).locator('[aria-colindex="2"]').click();
  for (const key of ["ControlOrMeta+End", "ArrowDown", "Shift+PageDown"]) {
    await page.keyboard.press(key);
    await expect(bodyRow(page, 200)).toBeInViewport();
  }
  await expect(bodyRow(page, 190)).toBeInViewport();
  await expect(bodyRow(page, 201)).toBeAttached({ timeout: 5000 });
});

test("a new sort replaces the rows while a page is loading", async ({
  page,
}) => {
  await setDelay(page, 1500);
  await scrollToEnd(page);
  await setDelay(page, 0);
  const grid = page.getByRole("grid", { name: "People" });
  await grid
    .getByRole("columnheader", { name: "Age" })
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("menuitemcheckbox", { name: "Sort ascending" }).click();

  const age = bodyRow(page, 1).locator('[aria-colindex="3"]');
  await expect(age).toHaveText("22");
  await page.waitForTimeout(1800);
  await expect(age).toHaveText("22");
  expect(await grid.evaluate((element) => element.scrollTop)).toBe(0);
});

test("an open editor keeps its text while rows arrive", async ({ page }) => {
  await scrollToEnd(page);
  await page.keyboard.press("Escape");
  const cell = page
    .locator('[role=row][aria-rowindex="199"]')
    .locator('[aria-colindex="2"]');
  await cell.click();
  await cell.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Still typing");
  await expect(bodyRow(page, 201)).toBeAttached({ timeout: 5000 });
  await page.keyboard.type(" here");
  await expect(cell).toHaveText("Still typing here");
});

test("keeps an edit made while a page is loading", async ({ page }) => {
  await scrollToEnd(page);
  const cell = bodyRow(page, 198).locator('[aria-colindex="2"]');
  await cell.click();
  await page.keyboard.type("Edited");
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText("Edited");
  await expect(bodyRow(page, 201)).toBeAttached({ timeout: 5000 });
  await expect(cell).toHaveText("Edited");
});

test("a renamed row shows once when the next page loads", async ({ page }) => {
  await setDelay(page, 0);
  const grid = page.getByRole("grid", { name: "People" });
  await grid
    .getByRole("columnheader", { name: "Name" })
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("menuitemcheckbox", { name: "Sort ascending" }).click();
  const name = bodyRow(page, 1).locator('[aria-colindex="2"]');
  await expect(name).toHaveText("Abdullah Gerhold");

  await name.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Alek Prohaska");
  await page.keyboard.press("Enter");
  await expect(name).not.toHaveText("Alek Prohaska");

  await scrollToEnd(page);
  await expect(bodyRow(page, 300)).toBeAttached();
  await grid.evaluate((element) => element.scrollTo({ top: 0 }));
  await expect(name).not.toHaveText("Alek Prohaska");
});

test("an edited search result keeps its value after the search closes", async ({
  page,
}) => {
  await setDelay(page, 0);
  const grid = page.getByRole("grid", { name: "People" });
  const name = bodyRow(page, 1).locator('[aria-colindex="2"]');
  const age = bodyRow(page, 1).locator('[aria-colindex="3"]');
  const firstName = await name.innerText();
  await name.click();
  await page.keyboard.press("ControlOrMeta+f");
  const search = page.getByRole("textbox", { name: "Find in table" });
  await search.fill(firstName);
  await expect(grid).not.toHaveAttribute("aria-rowcount", "12001");

  await age.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("77");
  await page.keyboard.press("Enter");
  await expect(age).toHaveText("77");
  await search.press("Escape");

  await expect(grid).toHaveAttribute("aria-rowcount", "12001");
  await expect(name).toHaveText(firstName);
  await expect(age).toHaveText("77");
});

function bodyRow(page: Page, rowNumber: number) {
  return page.locator(
    `[role=row][aria-rowindex="${rowNumber + 1}"]:has([aria-colindex])`,
  );
}

async function scrollToEnd(page: Page) {
  await page
    .getByRole("grid", { name: "People" })
    .evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
}

async function setDelay(page: Page, delay: number) {
  await page.getByLabel("Server delay").fill(String(delay));
}
