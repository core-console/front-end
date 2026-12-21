import { expect, type Locator } from "@playwright/test";

export type RenderedTextLine = {
  right: number;
  text: string;
};

export async function renderedTextLines(
  locator: Locator,
): Promise<RenderedTextLine[]> {
  return locator.evaluate((element) => {
    const characters: Array<{
      char: string;
      left: number;
      right: number;
      top: number;
    }> = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      for (let index = 0; index < text.length; index += 1) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        characters.push({
          char: text[index]!,
          left: rect.left,
          right: rect.right,
          top: rect.top,
        });
      }
    }
    const lines: Array<{
      characters: typeof characters;
      top: number;
    }> = [];
    for (const character of characters.sort((a, b) => a.top - b.top)) {
      const line = lines.find(
        (candidate) => Math.abs(candidate.top - character.top) <= 4,
      );
      if (line) line.characters.push(character);
      else lines.push({ characters: [character], top: character.top });
    }
    return lines.map((line) => {
      const charactersInLine = [...line.characters].sort(
        (a, b) => a.left - b.left,
      );
      let start = 0;
      let end = charactersInLine.length;
      while (start < end && charactersInLine[start]!.char.trim() === "")
        start += 1;
      while (end > start && charactersInLine[end - 1]!.char.trim() === "")
        end -= 1;
      const visible = charactersInLine.slice(start, end);
      return {
        right: visible.length
          ? Math.max(...visible.map((character) => character.right))
          : 0,
        text: visible.map((character) => character.char).join(""),
      };
    });
  });
}

export function expectNoMidGroupMoneyBreaks(lines: RenderedTextLine[]) {
  for (let index = 0; index < lines.length - 1; index += 1) {
    const current = lines[index]!.text;
    const next = lines[index + 1]!.text;
    expect(
      /\d$/.test(current) && /^[\d.,]/.test(next),
      `Money line break inside a group: "${current}" / "${next}"`,
    ).toBe(false);
  }
}

export async function expectGroupedMoneyLines(
  locator: Locator,
  expected: string,
  {
    currency = "CNY",
    rightAligned = false,
  }: { currency?: string; rightAligned?: boolean } = {},
) {
  const lines = await renderedTextLines(locator);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.map((line) => line.text.replace(/\s+/g, "")).join("")).toBe(
    expected.replace(/\s+/g, ""),
  );
  if (rightAligned) {
    const contentRight = await locator.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return (
        rect.right - Number.parseFloat(getComputedStyle(element).paddingRight)
      );
    });
    for (const line of lines) {
      expect(
        Math.abs(line.right - contentRight),
        `right-aligned Money line ${line.text}`,
      ).toBeLessThanOrEqual(1.5);
    }
  }
  for (const [index, line] of lines.entries()) {
    if (line.text === currency) {
      expect(index).toBe(lines.length - 1);
      continue;
    }
    const amountText = line.text.endsWith(` ${currency}`)
      ? line.text.slice(0, -(currency.length + 1))
      : line.text;
    const lastAmountLine = lines
      .slice(index + 1)
      .every((nextLine) => nextLine.text === currency);
    if (lastAmountLine) {
      expect(amountText).toMatch(/^[+−-]?\d{3}(?:,\d{3})*(?:\.\d+)?$/);
    } else {
      expect(amountText).toMatch(/^[+−-]?(?:\d{3},)+$/);
    }
  }
  return lines;
}

export async function expectCategoryPriority(
  accountCell: Locator,
  { categoryText, noteText }: { categoryText: string; noteText: string },
) {
  const category = accountCell.getByText(categoryText, { exact: false }).last();
  const note = accountCell.getByText(noteText, { exact: false }).last();
  const categoryBox = await category.boundingBox();
  const noteBox = await note.boundingBox();
  const contentWidth = await accountCell.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const styles = getComputedStyle(element);
    return (
      rect.width -
      Number.parseFloat(styles.paddingLeft) -
      Number.parseFloat(styles.paddingRight)
    );
  });
  expect(categoryBox).not.toBeNull();
  expect(noteBox).not.toBeNull();
  expect(categoryBox!.width).toBeGreaterThanOrEqual(contentWidth - 1);
  expect(noteBox!.y).toBeGreaterThanOrEqual(
    categoryBox!.y + categoryBox!.height - 1,
  );
}
