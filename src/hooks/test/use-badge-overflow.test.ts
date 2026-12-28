import { afterEach, describe, expect, it } from "vitest";

import {
  clearBadgeWidthCache,
  getBadgeListWidth,
} from "@/hooks/use-badge-overflow";

describe("getBadgeListWidth", () => {
  afterEach(clearBadgeWidthCache);

  it("measures an option named like a file apart from the file", () => {
    const name = "a".repeat(40);
    const option = {
      items: [`file:${name}`],
      getLabel: (label: string) => label,
    };
    const optionWidth = getBadgeListWidth(option);
    clearBadgeWidthCache();

    getBadgeListWidth({
      items: [name],
      getLabel: (label) => label,
      cacheKeyPrefix: "file",
      iconSize: 12,
      maxWidth: 100,
    });

    expect(getBadgeListWidth(option)).toBe(optionWidth);
  });
});
