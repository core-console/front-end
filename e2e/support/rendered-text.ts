import type { Locator } from "@playwright/test";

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
