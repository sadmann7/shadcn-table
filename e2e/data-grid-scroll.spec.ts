import { expect, test } from "@playwright/test";

const POINTER = { x: 400, y: 450 };

for (const base of ["radix", "base", "ui-sdk"]) {
  test(`${base} keeps focus in a cell clicked right after scrolling`, async ({
    page,
  }) => {
    await page.goto(`/bases/${base}?view=grid`, { waitUntil: "networkidle" });
    await page.mouse.move(POINTER.x, POINTER.y);
    await page.mouse.wheel(0, 2000);

    await page.waitForFunction(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest("[data-preview]") != null,
      POINTER,
      { polling: "raf" },
    );
    await page.mouse.down();
    await page.mouse.up();

    const cell = page.locator("[data-slot=data-grid-cell][data-focused]");
    await expect(cell).toBeFocused();

    const rowId = await cell.getAttribute("data-row-id");
    await page.keyboard.press("ArrowDown");
    await expect(cell).toBeFocused();
    await expect(cell).not.toHaveAttribute("data-row-id", rowId ?? "");
  });
}
