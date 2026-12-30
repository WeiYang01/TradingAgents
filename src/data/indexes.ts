// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * Market indexes read from Yahoo by its own spelling ("^STI"). Only indexes checked against Yahoo are
 * listed: each is a price index (Yahoo's adjusted close equals its close), so its returns leave out
 * dividends, and a comparison with dividend-adjusted stock prices would flatter the stocks. Yahoo also
 * lists total-return indexes, whose returns include dividends, so an index is never taken on its spelling
 * alone.
 *
 * Tauric names indexes as series keys (series:us.equity_index.sp500), so a "^" key is never Tauric's.
 */

type Index = {
  /** The name answers give it; Yahoo's own ("STI Index") is terse. */
  name: string;
  /** The venues Yahoo reports for it, as for a listing. */
  venues: readonly string[];
  /** Other spellings people use for it, as instrument keys are written once parsed. */
  aliases: readonly string[];
  /** The fund that tracks it, for benchmarks and comparisons with dividend-adjusted prices. */
  tracker: string;
};

export const INDEXES: { readonly [key: string]: Index } = {
  "^STI": {
    name: "Straits Times Index",
    venues: ["SES"],
    // XSES:STI is no SGX listing (Yahoo has no STI.SI); people write it for the index.
    aliases: ["XSES:STI"],
    tracker: "XSES:ES3",
  },
};

/** How price bars of an index are stated: as traded, with no dividends in them. */
export const INDEX_PRICE_BASIS = "unadjusted (price index: returns exclude dividends)";

/** The index a key names, by its own spelling or an alias, or undefined. */
export function indexOf(id: string): ({ key: string } & Index) | undefined {
  const upper = id.trim().toUpperCase();
  for (const [key, index] of Object.entries(INDEXES)) {
    if (key === upper || index.aliases.includes(upper)) return { key, ...index };
  }
  return undefined;
}

/**
 * Bare tickers that are also what people call an index: each is a US listing on Yahoo, so read as a
 * ticker it would be another company. Such a ticker is refused with both readings, for the user to choose.
 */
const AMBIGUOUS: { readonly [ticker: string]: { listing: string; company: string; index: string } } = {
  STI: { listing: "XNAS:STI", company: "Solidion Technology (Nasdaq, USD)", index: "^STI" },
};

/** Why a bare ticker cannot be read as it stands, or undefined when it can. */
export function ambiguity(key: string): string | undefined {
  const reading = AMBIGUOUS[key.trim().toUpperCase()];
  if (!reading) return undefined;
  const index = INDEXES[reading.index];
  return (
    `${key.trim().toUpperCase()} is ambiguous: as a ticker it is ${reading.company}, written ${reading.listing}; ` +
    `the ${index?.name ?? "index"} is ${reading.index}. Ask the user which they mean unless they already said.`
  );
}
