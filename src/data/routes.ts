// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * The one place that says which providers serve each capability, in order: Tauric first, then Yahoo
 * where Yahoo serves it (quotes and daily price history; statements, profiles and distributions of
 * Singapore listings only); prediction-market odds come from Polymarket.
 * MAS comes first for macro series: it serves only Singapore government securities yields, and passes
 * every other series on without a note.
 * A provider that is not configured, or does not implement the method asked, is skipped.
 */
import type { Capability } from "./capabilities.js";

export type ProviderName = "tauric" | "yahoo" | "polymarket" | "mas";

export const ROUTES: { readonly [Name in Capability]: readonly ProviderName[] } = {
  quotes: ["tauric", "yahoo"],
  priceHistory: ["tauric", "yahoo"],
  statements: ["tauric", "yahoo"],
  filings: ["tauric"],
  news: ["tauric"],
  profiles: ["tauric", "yahoo"],
  ownership: ["tauric"],
  corporateActions: ["tauric", "yahoo"],
  technicals: ["tauric"],
  macroSeries: ["mas", "tauric"],
  instruments: ["tauric"],
  syntheses: ["tauric"],
  crossSections: ["tauric"],
  markets: ["tauric"],
  predictionMarkets: ["polymarket"],
};
