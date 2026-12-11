// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * Yahoo's company figures for listings Tauric's SEC data cannot cover: statements, a profile and the
 * distribution history, for the venues in FUNDAMENTAL_VENUES only (Singapore). A US listing, or any
 * other venue, is outside this scope and passes to the next source without a note.
 *
 * What a reader must know, and every answer says: Yahoo restates its figures in place and keeps no
 * record of when a value was first known, so these are today's figures, never "as filed". Statements
 * come from Yahoo's fundamentals time series. Annual periods are reliable; interim ones exist only for
 * the few quarterly reporters (the banks), and then without cash flows: Yahoo carries no half-year
 * periods, which is how most Singapore companies and every S-REIT report. Yahoo's own dividend yield is not used:
 * for S-REITs it is often wrong (advanced distributions, irregular payment dates), so the yield and
 * rate are the trailing twelve months of distributions by ex-date over the last price.
 */

import type {
  Call,
  CorporateActions,
  Implementation,
  Instrument,
  Profiles,
  Statement,
  Statements,
} from "../capabilities.js";
import { DataError, OUTSIDE_SCOPE } from "../errors.js";
import { parseInstrument } from "../instrument-key.js";

const NAME = "Yahoo";

/** The venues (by MIC) whose company figures come from Yahoo. Extend only after checking a venue's currency units. */
export const FUNDAMENTAL_VENUES: ReadonlySet<string> = new Set(["XSES"]);

/** The calls of yahoo-finance2 this file uses, in the shapes it reads. */
export type YahooFundamentalsClient = {
  quote(symbol: string, options?: unknown, module?: { fetchOptions?: RequestInit }): Promise<YahooListing>;
  quoteSummary(
    symbol: string,
    options: { modules: string[] },
    module?: { fetchOptions?: RequestInit },
  ): Promise<YahooSummary>;
  fundamentalsTimeSeries(
    symbol: string,
    options: { period1: string; type: "annual" | "quarterly"; module: string },
    module?: { fetchOptions?: RequestInit; validateResult?: boolean },
  ): Promise<Record<string, unknown>[]>;
  chart(
    symbol: string,
    options: { period1: string; period2?: string; interval: "1d" | "1mo"; events?: string },
    module?: { fetchOptions?: RequestInit },
  ): Promise<YahooEvents>;
};

type YahooListing = {
  symbol: string;
  exchange?: string;
  fullExchangeName?: string;
  longName?: string;
  shortName?: string;
  currency?: string;
  financialCurrency?: string;
  regularMarketPrice?: number;
};
type Num = number | null | undefined;
type YahooSummary = {
  assetProfile?: {
    sector?: string;
    industry?: string;
    country?: string;
    website?: string;
    longBusinessSummary?: string;
    fullTimeEmployees?: number;
  };
  summaryDetail?: { marketCap?: Num; trailingPE?: Num; forwardPE?: Num; payoutRatio?: Num; beta?: Num };
  defaultKeyStatistics?: {
    enterpriseValue?: Num;
    priceToBook?: Num;
    pegRatio?: Num;
    sharesOutstanding?: Num;
    floatShares?: Num;
    heldPercentInstitutions?: Num;
    heldPercentInsiders?: Num;
  };
  financialData?: {
    financialCurrency?: string;
    profitMargins?: Num;
    operatingMargins?: Num;
    returnOnAssets?: Num;
    returnOnEquity?: Num;
    revenueGrowth?: Num;
    earningsGrowth?: Num;
    totalCash?: Num;
    totalDebt?: Num;
    debtToEquity?: Num;
    currentRatio?: Num;
    quickRatio?: Num;
  };
  price?: { marketCap?: Num };
};
type YahooEvents = {
  meta: { currency?: string | null; exchangeTimezoneName?: string };
  events?: {
    dividends?: { date: Date; amount: number }[];
    splits?: { date: Date; numerator: number; denominator: number }[];
  };
};

/** The listing `key` names on Yahoo, when its company figures are Yahoo's to give. */
function listingOf(key: string, spell: (mic: string, code: string) => string | undefined): string {
  const { kind, id } = parseInstrument(key);
  const [mic, code] = id.includes(":") ? (id.split(":", 2) as [string, string]) : [undefined, id];
  const symbol = kind === "security" && mic && FUNDAMENTAL_VENUES.has(mic) ? spell(mic, code) : undefined;
  if (!symbol) {
    throw new DataError(
      "unsupported",
      `Yahoo gives company figures for Singapore listings only, not ${key}`,
      {
        source: NAME,
        code: OUTSIDE_SCOPE,
      },
    );
  }
  return symbol;
}

/** Statement lines the tools read by name, spelled as they read them; the rest are spelled from Yahoo's keys. */
const NAMED: Record<string, string> = {
  operatingCashFlow: "Net Cash from Operating Activities",
  capitalExpenditure: "Payments to Acquire PP&E",
  // Only interest paid within operating activities: under IFRS it may sit in financing, where the
  // operating flow is already before it, and adding it back would count it twice.
  interestPaidCFO: "Interest Paid, Excluding Capitalized Interest, Operating Activities",
  interestPaidCFF: "Interest Paid, Financing Activities",
  stockBasedCompensation: "Share-Based Compensation",
};
const MODULES = {
  income_statement: "financials",
  balance_sheet: "balance-sheet",
  cash_flow: "cash-flow",
} as const;
const MONTHS: Record<string, number> = { "3M": 3, "6M": 6, "12M": 12 };
/** Lines Yahoo derives for its own screens, not reported figures. */
const LEFT_OUT = new Set(["TYPE", "date", "periodType", "taxRateForCalcs", "taxEffectOfUnusualItems"]);

/** Words Yahoo's keys run together ("provisionandWriteOffofAssets"), apart. */
const GLUED: [RegExp, string][] = [
  [/Provisionand/g, "Provision and"],
  [/Offof/g, "Off of"],
  [/Feesand/g, "Fees and"],
  [/Associatesand/g, "Associates and"],
  [/Incomefrom/g, "Income from"],
  [/Availto/g, "Avail to"],
];

function label(key: string): string {
  const named = NAMED[key];
  if (named) return named;
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
  return GLUED.reduce((text, [glued, apart]) => text.replace(glued, apart), spaced);
}

function unitOf(key: string, currency: string | null): string | null {
  if (/EPS$/i.test(key) || /PerShare/i.test(key)) return currency ? `${currency}/shares` : null;
  if (/Shares(Number|Issued)?$|AverageShares|ShareIssued/i.test(key)) return "shares";
  return currency;
}

function isoDate(value: unknown): string | null {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

function startOf(end: string, months: number): string {
  // `months` before the day after the end: 2026-06-30 over 3 months starts 2026-04-01.
  const date = new Date(`${end}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function instrumentOf(listing: YahooListing): Instrument {
  return {
    key: listing.symbol,
    name: listing.longName ?? listing.shortName ?? listing.symbol,
    venue: listing.fullExchangeName ?? null,
    currency: listing.currency ?? null,
  };
}

/** Wrap a yahoo-finance2 call: its failures become the DataErrors the router reads. */
type Called = <T>(work: () => Promise<T>) => Promise<T>;

export function yahooFundamentals(
  client: YahooFundamentalsClient,
  helpers: {
    spell: (mic: string, code: string) => string | undefined;
    venues: (mic: string) => readonly string[];
    called: Called;
    now: () => Date;
  },
): {
  statements: Implementation<Statements>;
  profiles: Implementation<Profiles>;
  corporateActions: Implementation<CorporateActions>;
} {
  const { called, now } = helpers;
  const fetchOptions = (call?: Call) => ({ fetchOptions: call?.signal ? { signal: call.signal } : {} });

  /** The listing on Yahoo, checked to be on the venue asked for. */
  const listing = async (key: string, call?: Call): Promise<YahooListing> => {
    const symbol = listingOf(key, helpers.spell);
    const answer = await called(() => client.quote(symbol, {}, fetchOptions(call)));
    if (!answer) throw new DataError("no_data", `Yahoo has no listing ${key}`, { source: NAME });
    const mic = parseInstrument(key).id.split(":")[0] as string;
    if (!helpers.venues(mic).includes(answer.exchange ?? "")) {
      throw new DataError(
        "unsupported",
        `Yahoo's ${symbol} is a listing on ${answer.fullExchangeName ?? "another venue"}`,
        {
          source: NAME,
        },
      );
    }
    return answer;
  };

  /** Distributions and splits over the listing's whole history, oldest first. */
  const events = async (symbol: string, call?: Call) => {
    const answer = await called(() =>
      client.chart(
        symbol,
        { period1: "1990-01-01", interval: "1mo", events: "div|split" },
        fetchOptions(call),
      ),
    );
    const dividends = [...(answer.events?.dividends ?? [])].sort((a, b) => +a.date - +b.date);
    const splits = [...(answer.events?.splits ?? [])].sort((a, b) => +a.date - +b.date);
    // An event's date is its ex-date at the exchange, whatever instant Yahoo stamps it with.
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: answer.meta.exchangeTimezoneName ?? "UTC" });
    const dated = <T extends { date: Date }>(one: T) => ({ ...one, day: day.format(one.date) });
    return {
      dividends: dividends.map(dated),
      splits: splits.map(dated),
      currency: answer.meta.currency ?? null,
    };
  };

  return {
    statements: {
      statement: async (key, { statement, periodType, limit, after }, call) => {
        const found = await listing(key, call);
        const currency = found.financialCurrency ?? found.currency ?? null;
        const rows = await called(() =>
          client.fundamentalsTimeSeries(
            found.symbol,
            { period1: "2000-01-01", type: periodType, module: MODULES[statement] },
            { ...fetchOptions(call), validateResult: false },
          ),
        );
        // Newest first; a row with no reported line (Yahoo lists empty periods) is left out.
        const periods: Statement["periods"] = (rows ?? [])
          .flatMap((row) => {
            const end = isoDate(row.date);
            const months = MONTHS[String(row.periodType)] ?? (periodType === "annual" ? 12 : 3);
            if (!end) return [];
            const lines = Object.entries(row)
              .filter(([name, value]) => !LEFT_OUT.has(name) && finite(value))
              .map(([name, value]) => ({
                line: label(name),
                value: value as number,
                unit: unitOf(name, currency),
                // A balance sheet is at its end date; it spans no period.
                period_start: statement === "balance_sheet" ? null : startOf(end, months),
              }));
            return lines.length ? [{ period_end: end, lines }] : [];
          })
          .sort((a, b) => b.period_end.localeCompare(a.period_end))
          .filter((period) => !after || period.period_end < after);
        if (!periods.length && periodType === "quarterly" && !after) {
          throw new DataError(
            "no_data",
            `Yahoo has no quarterly ${statement.replaceAll("_", " ")} for ${key}: it carries no half-year periods (how most Singapore companies report), and no quarterly cash flows even for quarterly reporters. Ask for annual periods`,
            { source: NAME },
          );
        }
        const shown = periods.slice(0, limit);
        const more = periods.length > limit ? (shown.at(-1)?.period_end ?? null) : null;
        return {
          instrument: instrumentOf(found),
          periods: shown,
          succession: { registrants: [], stopsAt: [] },
          next_cursor: more,
        };
      },
    },

    profiles: {
      profile: async (key, call) => {
        const found = await listing(key, call);
        const [summary, history] = await Promise.all([
          called(() =>
            client.quoteSummary(
              found.symbol,
              {
                modules: ["assetProfile", "summaryDetail", "defaultKeyStatistics", "financialData", "price"],
              },
              fetchOptions(call),
            ),
          ),
          events(found.symbol, call),
        ]);
        const profile = summary.assetProfile ?? {};
        const detail = summary.summaryDetail ?? {};
        const stats = summary.defaultKeyStatistics ?? {};
        const money = summary.financialData ?? {};
        const price = found.regularMarketPrice;
        // The last year's distributions by ex-date, in the listing's currency.
        const yearAgo = new Date(now().getTime() - 365 * 86_400_000);
        const trailing = history.dividends.filter((one) => one.date >= yearAgo);
        const rate = trailing.length ? trailing.reduce((sum, one) => sum + one.amount, 0) : null;
        const value = (n: Num) => (finite(n) ? n : null);
        return {
          instrument: instrumentOf(found),
          dataset_status: { refreshed_at: now().toISOString() },
          sector: profile.sector ?? null,
          industry: profile.industry ?? null,
          country: profile.country ?? null,
          financial_currency: money.financialCurrency ?? found.financialCurrency ?? null,
          market_cap: value(summary.price?.marketCap ?? detail.marketCap),
          enterprise_value: value(stats.enterpriseValue),
          pe_ratio: value(detail.trailingPE),
          forward_pe: value(detail.forwardPE),
          peg_ratio: value(stats.pegRatio),
          price_to_book: value(stats.priceToBook),
          profit_margin: value(money.profitMargins),
          operating_margin: value(money.operatingMargins),
          return_on_assets: value(money.returnOnAssets),
          return_on_equity: value(money.returnOnEquity),
          revenue_growth: value(money.revenueGrowth),
          earnings_growth: value(money.earningsGrowth),
          total_cash: value(money.totalCash),
          total_debt: value(money.totalDebt),
          // Yahoo states it as a percent (58.97); the profile's is a ratio (0.5897).
          debt_to_equity: finite(money.debtToEquity) ? money.debtToEquity / 100 : null,
          current_ratio: value(money.currentRatio),
          quick_ratio: value(money.quickRatio),
          dividend_rate: rate,
          dividend_yield: rate !== null && finite(price) && price > 0 ? rate / price : null,
          payout_ratio: value(detail.payoutRatio),
          beta: value(detail.beta),
          shares_outstanding: value(stats.sharesOutstanding),
          float_shares: value(stats.floatShares),
          employees: value(profile.fullTimeEmployees),
          website: profile.website ?? null,
          description: profile.longBusinessSummary ?? null,
          institutional_ownership: value(stats.heldPercentInstitutions),
          insider_ownership: value(stats.heldPercentInsiders),
          field_states: {
            all_figures: {
              reason:
                "Yahoo's current figures, restated in place: not as first reported, and not for any earlier date",
            },
            dividend_rate: {
              reason:
                "the sum of distributions with ex-dates in the last 365 days (special and advanced distributions included), not Yahoo's indicated rate",
            },
            ...(profile.industry && /REIT/i.test(profile.industry)
              ? {
                  debt_to_equity: {
                    reason:
                      "total debt over equity, not a REIT's gearing (borrowings over deposited property, as MAS caps it): take gearing from the REIT's own results",
                  },
                }
              : {}),
          },
        };
      },
    },

    corporateActions: {
      list: async (key, call) => {
        const found = await listing(key, call);
        const history = await events(found.symbol, call);
        const currency = history.currency ?? found.currency ?? null;
        const actions = [
          ...history.dividends.map((one) => ({
            ex_date: one.day,
            action_type: "dividend",
            value: one.amount,
            unit: currency,
            cash_basis: "split_adjusted",
            revised: false,
          })),
          ...history.splits.map((one) => ({
            ex_date: one.day,
            action_type: "split",
            value: one.denominator ? one.numerator / one.denominator : null,
            unit: "ratio",
            cash_basis: null,
            revised: false,
          })),
        ].sort((a, b) => b.ex_date.localeCompare(a.ex_date));
        return { instrument: instrumentOf(found), actions, through: null, stale: null };
      },
    },
  };
}
