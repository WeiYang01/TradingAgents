// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * What the app says under an answer about the computations behind it, whatever the model wrote: that
 * the series it compared are not like for like, and the risk-free rate its risk-adjusted figures use.
 * A model can drop or misstate a tool's note; these lines come from the results themselves.
 */
import type { EvidenceRecord } from "../tools/evidence-store.js";
import { MIXED_BASIS } from "../tools/series.js";

/** Figures that depend on the risk-free rate, named in an answer. */
const RATE_FIGURES = /\b(sharpe|sortino|alpha|information ratio)\b/i;

type Payload = { notes?: unknown; risk_free_annual_pct?: unknown; risk_free_source?: unknown };

/** The caveats for an answer, from the records of its turn, each said once. */
export function answerCaveats({
  answer,
  question,
  records,
}: {
  answer: string;
  question: string;
  records: readonly EvidenceRecord[];
}): string[] {
  if (answer.trim() === "") return [];
  const caveats = new Set<string>();
  const rates = new Set<string>();
  for (const record of records) {
    const payload = record.payload as Payload | undefined;
    if (!payload || typeof payload !== "object") continue;
    const notes = Array.isArray(payload.notes) ? payload.notes : [];
    for (const note of notes)
      if (typeof note === "string" && note.startsWith(MIXED_BASIS)) caveats.add(capitalized(note));
    const pct = payload.risk_free_annual_pct;
    const source = payload.risk_free_source;
    if (typeof pct === "number" && typeof source === "string") rates.add(rateLine(pct, source, question));
  }
  // The rate matters only where the answer states a figure that depends on it.
  if (RATE_FIGURES.test(answer)) for (const rate of rates) caveats.add(rate);
  return [...caveats];
}

/** The rate as the reader needs it: how much, and who chose it. */
function rateLine(pct: number, source: string, question: string): string {
  const who =
    source === "as given"
      ? mentions(question, pct)
        ? "as you gave it"
        : "chosen by the model, not taken from your question or from data"
      : source;
  return `Sharpe, Sortino and alpha here use a risk-free rate of ${pct}% a year (${who}).`;
}

/** Whether the question writes the number `pct` (3, 3.0 or 3%). */
function mentions(question: string, pct: number): boolean {
  const numbers = question.match(/\d+(?:\.\d+)?/g) ?? [];
  return numbers.some((one) => Number(one) === pct);
}

function capitalized(note: string): string {
  const text = `${note.charAt(0).toUpperCase()}${note.slice(1)}`;
  return text.endsWith(".") ? text : `${text}.`;
}
