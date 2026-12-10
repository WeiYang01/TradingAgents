// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * The Monetary Authority of Singapore as a provider: daily benchmark yields of Singapore Government
 * Securities (T-bills and bonds) as macro series, from MAS's "SGS Prices and Yields - Benchmark Issues"
 * download, which needs no key. MAS publishes no API for these yields, so the page's own form is asked
 * for its CSV: one GET for the form's state, one POST for the file.
 *
 * Only series keyed `sg.mas.*`, and searches that name Singapore, are this provider's. Anything else is
 * passed on as outside its scope, which the router does not report as a failure.
 */

import { addDays } from "../../contracts/index.js";
import { REQUEST_MS } from "../../contracts/limits.js";
import type {
  Call,
  DataProvider,
  SeriesMeta,
  SeriesObservation,
  SeriesObservations,
} from "../capabilities.js";
import { DataError, OUTSIDE_SCOPE } from "../errors.js";

const NAME = "MAS";
const PAGE = "https://eservices.mas.gov.sg/statistics/fdanet/BenchmarkPricesAndYields.aspx";
const FORM = "ctl00$ContentPlaceHolder1$";
const EVIDENCE = "MAS, SGS benchmark issues: average closing bid yields of SGS primary dealers";

/** Each series: its key, its name, the form's checkbox for it, and the CSV column it comes back as. */
const SERIES = [
  { key: "sg.mas.tbill_6m", tenor: "6-month", kind: "Treasury bill", box: "SixMonthTreasuryBillYield" },
  { key: "sg.mas.tbill_1y", tenor: "1-year", kind: "Treasury bill", box: "OneYearTreasuryBillYield" },
  { key: "sg.mas.sgs_2y", tenor: "2-year", kind: "government bond", box: "TwoYearBondYield" },
  { key: "sg.mas.sgs_5y", tenor: "5-year", kind: "government bond", box: "FiveYearBondYield" },
  { key: "sg.mas.sgs_10y", tenor: "10-year", kind: "government bond", box: "TenYearBondYield" },
  { key: "sg.mas.sgs_15y", tenor: "15-year", kind: "government bond", box: "FifteenYearBondYield" },
  { key: "sg.mas.sgs_20y", tenor: "20-year", kind: "government bond", box: "TwentyYearBondYield" },
  { key: "sg.mas.sgs_30y", tenor: "30-year", kind: "government bond", box: "ThirtyYearBondYield" },
  { key: "sg.mas.sgs_50y", tenor: "50-year", kind: "government bond", box: "FiftyYearBondYield" },
].map((series) => ({ ...series, name: `Singapore ${series.tenor} ${series.kind} yield (SGS)` }));
type Series = (typeof SERIES)[number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function meta(series: Series): SeriesMeta {
  return {
    key: series.key,
    name: series.name,
    frequency: "daily",
    unit: { kind: "percent" },
    as_published: { unit: "% a year", frequency: "daily (SGS trading days)" },
  };
}

function outside(what: string): DataError {
  return new DataError(
    "unsupported",
    `${NAME} serves Singapore government securities yields only, not ${what}`,
    {
      source: NAME,
      code: OUTSIDE_SCOPE,
    },
  );
}

export function masProvider(options: { fetch?: typeof globalThis.fetch; now?: () => Date } = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());

  const search = async (query: string): Promise<SeriesMeta[]> => {
    const text = query.toLowerCase();
    // Only a search that names Singapore is this provider's; a bare "T-bill" is most likely a US one.
    if (!/\b(singapore|sgs|sgd|mas)\b/.test(text)) throw outside(`"${query}"`);
    // A tenor in the query narrows the list; without one, every series is a candidate.
    const tenor = /(\d+)\s*-?\s*(month|mo|m|year|yr|y)\b/.exec(text);
    const wanted = tenor ? `${tenor[1]}-${/^m/.test(tenor[2] as string) ? "month" : "year"}` : undefined;
    const bills = /t-?bill|treasury bill/.test(text);
    const bonds = /bond/.test(text);
    const found = SERIES.filter(
      (series) =>
        series.name.toLowerCase() === text ||
        series.key === text ||
        ((!wanted || series.tenor === wanted) &&
          (!bills || series.kind === "Treasury bill") &&
          (!bonds || series.kind === "government bond")),
    );
    return found.map(meta);
  };

  const observations = async (
    key: string,
    query: { limit: number; end?: string },
    signal?: AbortSignal,
  ): Promise<SeriesObservations> => {
    const bare = key.replace(/^series:/, "");
    if (!bare.startsWith("sg.mas.")) throw outside(key);
    const series = SERIES.find((one) => one.key === bare);
    if (!series) {
      throw new DataError(
        "invalid",
        `${NAME} has no series ${bare}; its keys: ${SERIES.map((s) => s.key).join(", ")}`,
        {
          source: NAME,
        },
      );
    }
    const end = query.end ?? sgtDate(now());
    // Trading days run about 250 a year: half again as many calendar days, and two weeks of holidays,
    // usually cover the limit. When they do not (an end past the latest quote, a gap in the series),
    // a year is asked for once more. The file comes by whole months, so its earlier days are kept too.
    const read = async (days: number) => {
      const from = addDays(end, -days);
      const rows = parse(await download(fetchImpl, series, from, end, signal));
      return { from, rows: rows.filter((row) => row.date <= end) };
    };
    const days = Math.ceil(query.limit * 1.5) + 14;
    let { from, rows } = await read(days);
    if (rows.length < query.limit && days < 366) ({ from, rows } = await read(366));
    const shown = rows.slice(-query.limit);
    const first = shown[0];
    return {
      series: meta(series),
      coverage: {
        // Earlier days exist when this one is not the series' first: the page goes back to 1988.
        continue_end: first ? addDays(first.date, -1) : null,
        ...(shown.length ? {} : { complete_reason: `no yields quoted from ${from} to ${end}` }),
      },
      observations: shown.map(
        (row): SeriesObservation => ({
          value: row.value,
          evidence: EVIDENCE,
          period: { kind: "day", start: row.date, label: row.date },
        }),
      ),
    };
  };

  return {
    name: NAME,
    capabilities: {
      macroSeries: {
        search: (query: string, _call?: Call) => search(query),
        observations: (key, query, call?) => observations(key, query, call?.signal),
      },
    },
  } satisfies DataProvider;
}

/** The day it is in Singapore (UTC+8, no daylight saving). */
function sgtDate(at: Date): string {
  return new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** The CSV of one series from `from` to `end`, by month as the form takes them. */
async function download(
  fetchImpl: typeof globalThis.fetch,
  series: Series,
  from: string,
  end: string,
  signal?: AbortSignal,
): Promise<string> {
  const timeout = AbortSignal.timeout(REQUEST_MS.mas);
  const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const request = async (init?: RequestInit) => {
    try {
      const response = await fetchImpl(PAGE, { ...init, signal: both });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (cause) {
      const what =
        (cause as { name?: string })?.name === "AbortError" ? "the request was cancelled" : String(cause);
      throw new DataError("unavailable", `${NAME} could not be read (${what})`, { source: NAME });
    }
  };
  const page = await (await request()).text();
  const form = new URLSearchParams({
    __VIEWSTATE: hidden(page, "__VIEWSTATE"),
    __VIEWSTATEGENERATOR: hidden(page, "__VIEWSTATEGENERATOR"),
    __EVENTVALIDATION: hidden(page, "__EVENTVALIDATION"),
    [`${FORM}StartYearDropDownList`]: from.slice(0, 4),
    [`${FORM}StartMonthDropDownList`]: String(Number(from.slice(5, 7))),
    [`${FORM}EndYearDropDownList`]: end.slice(0, 4),
    [`${FORM}EndMonthDropDownList`]: String(Number(end.slice(5, 7))),
    [`${FORM}FrequencyDropDownList`]: "D",
    [`${FORM}${series.box}CheckBox`]: "on",
    [`${FORM}DownloadButton`]: "Download",
  });
  const response = await request({
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  // A maintenance page or a changed form comes back as HTML, not the file.
  if (!/text\/csv/i.test(response.headers.get("content-type") ?? "")) {
    throw new DataError("unavailable", `${NAME} did not return its yields file (the page may have changed)`, {
      source: NAME,
    });
  }
  return response.text();
}

/** A hidden field of the form, as the page gives it. */
function hidden(page: string, name: string): string {
  const match = new RegExp(`name="${name}"[^>]*value="([^"]*)"`).exec(page);
  if (!match) {
    throw new DataError("unavailable", `${NAME}'s yields page has no ${name} (the page may have changed)`, {
      source: NAME,
    });
  }
  return decodeEntities(match[1] as string);
}

function decodeEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

/**
 * The rows of the file, oldest first: `year,month,day,value`, where a year or month left blank is the
 * one above. A day with no value quoted is left out; title, header and footnote lines are skipped.
 */
export function parse(csv: string): { date: string; value: number }[] {
  const rows: { date: string; value: number }[] = [];
  let year = "";
  let month = "";
  for (const line of csv.split(/\r?\n/)) {
    const cells = line.split(",");
    if (cells.length < 4) continue;
    const [y, m, d, v] = cells.map((cell) => cell.trim()) as [string, string, string, string];
    if (/^\d{4}$/.test(y)) year = y;
    if (MONTHS.includes(m)) month = String(MONTHS.indexOf(m) + 1).padStart(2, "0");
    if (!/^\d{1,2}$/.test(d) || !year || !month) continue;
    const value = Number(v);
    if (v === "" || !Number.isFinite(value)) continue;
    rows.push({ date: `${year}-${month}-${d.padStart(2, "0")}`, value });
  }
  return rows;
}
