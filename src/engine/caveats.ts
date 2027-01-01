// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * What the app says under an answer about the computations behind it, whatever the model wrote: that
 * the series it compared are not like for like, and the risk-free rate its risk-adjusted figures use.
 * A model can drop or misstate a tool's note; these lines come from the results themselves, one line for
 * each thing to know however many calls said it.
 */
import type { EvidenceRecord } from "../tools/evidence-store.js";
import { carriesDividends, dividendMismatch, excludesDividends, MIXED_BASIS } from "../tools/series.js";

/** Figures that depend on the risk-free rate, named in an answer. */
const RATE_FIGURES = /\b(sharpe|sortino|alpha)\b/i;

/** The figures each computation's risk-free rate goes into. */
const FIGURES_OF: Readonly<Record<string, string>> = {
  returns_risk: "Sharpe and Sortino",
  beta: "Alpha",
};

type Payload = {
  notes?: unknown;
  risk_free_annual_pct?: unknown;
  risk_free_source?: unknown;
  symbol?: unknown;
  price_basis?: unknown;
  key?: unknown;
  series?: unknown;
  periods?: unknown;
};

const payloadOf = (record: EvidenceRecord | undefined): Payload | undefined =>
  record?.payload && typeof record.payload === "object" ? (record.payload as Payload) : undefined;

/** The caveats for an answer, from the records of its turn (`get` finds a record they referenced). */
export function answerCaveats({
  answer,
  question,
  records,
  get,
}: {
  answer: string;
  question: string;
  records: readonly EvidenceRecord[];
  get: (id: string) => EvidenceRecord | undefined;
}): string[] {
  if (answer.trim() === "") return [];
  return [
    ...basisCaveats(records, get),
    ...(RATE_FIGURES.test(answer) ? rateCaveats(records, question) : []),
  ];
}

/**
 * One line for all the like-for-like mismatches of the turn: the series that carry dividends and those
 * that do not, read from the price results the computations referenced, by their symbols. A computation
 * of series given directly says its own note, once.
 */
function basisCaveats(records: readonly EvidenceRecord[], get: (id: string) => EvidenceRecord | undefined) {
  const withDividends: string[] = [];
  const without: string[] = [];
  const unresolved = new Set<string>();
  for (const record of records) {
    const notes = payloadOf(record)?.notes;
    const mixed = Array.isArray(notes)
      ? notes.filter((note): note is string => typeof note === "string" && note.startsWith(MIXED_BASIS))
      : [];
    if (!mixed.length) continue;
    const inputs = record.inputs.map((id) => payloadOf(get(id))).filter((one) => one !== undefined);
    let found = false;
    for (const input of inputs) {
      const { symbol, price_basis: basis } = input;
      if (typeof symbol !== "string" || typeof basis !== "string") continue;
      const side = carriesDividends(basis) ? withDividends : excludesDividends(basis) ? without : undefined;
      if (!side) continue;
      side.push(symbol);
      found = true;
    }
    if (!found) for (const note of mixed) unresolved.add(note);
  }
  const lines = withDividends.length && without.length ? [dividendMismatch(withDividends, without)] : [];
  if (!lines.length) lines.push(...unresolved);
  return lines.map(sentence);
}

/**
 * The risk-free rate behind the answer's risk-adjusted figures: one line when every computation used the
 * same one, else which figures used which. A rate the model passed is checked against the yields the
 * turn read, so one taken from data is not called its own choice.
 */
function rateCaveats(records: readonly EvidenceRecord[], question: string): string[] {
  const yields = readYields(records);
  const groups = new Map<string, { pct: number; who: string; uses: string[] }>();
  for (const record of records) {
    const payload = payloadOf(record);
    const pct = payload?.risk_free_annual_pct;
    const source = payload?.risk_free_source;
    if (typeof pct !== "number" || typeof source !== "string") continue;
    const who = source === "as given" ? givenBy(pct, question, yields) : source;
    const key = `${pct}|${who}`;
    const group = groups.get(key) ?? { pct, who, uses: [] };
    group.uses.push(`${FIGURES_OF[record.tool] ?? record.tool} (${record.label})`);
    groups.set(key, group);
  }
  const all = [...groups.values()];
  if (all.length === 0) return [];
  if (all.length === 1) {
    const [only] = all as [(typeof all)[number]];
    return [`${only.uses.join("; ")}: risk-free rate ${only.pct}% a year (${only.who}).`];
  }
  return [
    `The risk-free rate differs between figures. ${all
      .map((group) => `${group.uses.join("; ")}: ${group.pct}% a year (${group.who})`)
      .join(". ")}.`,
  ];
}

/** Where a rate the model passed came from: the question, a yield the turn read, or the model alone. */
function givenBy(pct: number, question: string, yields: readonly { value: number; name: string }[]): string {
  if (mentions(question, pct)) return "as you gave it";
  const near = yields.find((one) => Math.abs(one.value - pct) <= 0.05);
  if (near) return `passed by the model, near ${near.name}`;
  return "chosen by the model, not taken from your question or from data";
}

/** The latest value of each macro series the turn read: the yields a passed rate may come from. */
function readYields(records: readonly EvidenceRecord[]): { value: number; name: string }[] {
  return records.flatMap((record) => {
    if (record.tool !== "macro_series") return [];
    const payload = payloadOf(record);
    const periods = Array.isArray(payload?.periods)
      ? (payload.periods as { value?: unknown; start?: unknown }[])
      : [];
    const last = periods.findLast((period) => typeof period.value === "number");
    if (!last) return [];
    const key = typeof payload?.key === "string" ? payload.key : "a series";
    return [
      {
        value: last.value as number,
        name: `${key} at ${last.value}% on ${String(last.start ?? "its latest date")}`,
      },
    ];
  });
}

/** Whether the question writes the number `pct` (3, 3.0 or 3%). */
function mentions(question: string, pct: number): boolean {
  const numbers = question.match(/\d+(?:\.\d+)?/g) ?? [];
  return numbers.some((one) => Number(one) === pct);
}

function sentence(note: string): string {
  const text = `${note.charAt(0).toUpperCase()}${note.slice(1)}`;
  return text.endsWith(".") ? text : `${text}.`;
}
