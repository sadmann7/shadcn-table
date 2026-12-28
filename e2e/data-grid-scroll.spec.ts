import { expect, type Page, test } from "@playwright/test";

const POINTER = { x: 400, y: 450 };

for (const base of ["radix", "base", "ui-sdk"]) {
  test(`${base} keeps focus in a cell clicked right after scrolling`, async ({
    page,
  }) => {
    await page.goto(`/bases/${base}?view=grid`, { waitUntil: "networkidle" });
    await page.mouse.move(POINTER.x, POINTER.y);

    // Previews last about 150ms, which a slow machine can miss.
    await expect(async () => {
      await page.mouse.wheel(0, 1000);
      expect(await getIsPreviewPressed(page)).toBe(true);
    }).toPass();

    const cell = page.locator("[data-slot=data-grid-cell][data-focused]");
    await expect(cell).toBeFocused();

    const rowId = await cell.getAttribute("data-row-id");
    await page.keyboard.press("ArrowDown");
    await expect(cell).toBeFocused();
    await expect(cell).not.toHaveAttribute("data-row-id", rowId ?? "");
  });
}

async function getIsPreviewPressed(page: Page) {
  await page.waitForFunction(
    ({ x, y }) =>
      document.elementFromPoint(x, y)?.closest("[data-preview]") != null,
    POINTER,
    { polling: "raf", timeout: 2_000 },
  );
  const isPreviewPressed = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        document.addEventListener(
          "mousedown",
          ({ target }) =>
            resolve(
              target instanceof Element &&
                target.closest("[data-preview]") !== null,
            ),
          { capture: true, once: true },
        );
      }),
  );
  await page.mouse.down();
  await page.mouse.up();
  return isPreviewPressed;
}
