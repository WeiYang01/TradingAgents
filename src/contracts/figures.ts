// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * Figures in an answer: the numbers a reader would take as data (a price, a rate, a change, an amount),
 * as opposed to list numbers, small counts, years and dates. Used to tell when an answer states figures
 * that no fetched result stands behind.
 */

/** What is never a figure: citations ([e7]), ISO dates and times, and fenced or inline code. */
const NOT_FIGURES = [
  /```[\s\S]*?```/g,
  /`[^`\n]*`/g,
  /\[\s*e[1-9][^\]]*\]/g,
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
];

/**
 * A number as written: an optional currency mark, digits with optional thousands commas and decimals, an
 * optional percent sign. Not inside a word or a code (D05.SI, e7, 1.0.4), and not the start of a longer
 * dotted run.
 */
const NUMBER = /(?<![\w.,])(S\$|US\$|[$€£¥])?\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?!\.\d|[\w])(\s?%)?/g;

/** A number's value, commas and marks left out. */
function amountOf(digits: string, decimals: string | undefined): number {
  return Number(`${digits.replaceAll(",", "")}${decimals ?? ""}`);
}

/** Every number written in `text`, by value (for a question, whose numbers are the person's own). */
export function numbersIn(text: string): Set<number> {
  const values = new Set<number>();
  for (const match of text.matchAll(NUMBER)) values.add(amountOf(match[2] as string, match[3]));
  return values;
}

/**
 * The figures `text` states, as written: a number with a decimal part, a percent sign, a currency mark or
 * thousands commas, or a whole number of 100 or more that is not a year (1900 to 2100). Numbers written
 * in `given` (the question) are the person's own and left out.
 */
export function figuresIn(text: string, given = ""): string[] {
  const own = numbersIn(given);
  let plain = text;
  for (const pattern of NOT_FIGURES) plain = plain.replace(pattern, " ");
  const figures: string[] = [];
  for (const match of plain.matchAll(NUMBER)) {
    const [whole, currency, digits, decimals, percent] = match as unknown as [
      string,
      string | undefined,
      string,
      string | undefined,
      string | undefined,
    ];
    const value = amountOf(digits, decimals);
    if (own.has(value)) continue;
    const marked = Boolean(currency || decimals || percent || digits.includes(","));
    const year = !marked && Number.isInteger(value) && value >= 1900 && value <= 2100;
    if (marked || (value >= 100 && !year)) figures.push(whole.trim());
  }
  return figures;
}
