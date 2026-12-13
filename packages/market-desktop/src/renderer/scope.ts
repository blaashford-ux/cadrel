/**
 * What Cadrel offers Market's view (`window.cadrelScope`): the Series and Book it has open, and saving a category or a comp to that Series.
 * Market is global (docs/OVERHAUL-PLAN.md): it shows every category whatever Series is open, so it reads the scope only to offer *Save to series*.
 * Market on its own has no `cadrelScope`.
 */
export interface MarketScope {
  project: string | null;
  projectName: string | null;
  bookName: string | null;
  links: { module: string; ref: string }[];
}

declare global {
  interface Window {
    cadrelScope?: {
      get(): Promise<MarketScope>;
      onChange(cb: (s: MarketScope) => void): () => void;
      /** Keeps a category or a comp (ASIN) with the Series Cadrel is showing. */
      save?(module: 'market' | 'comp', ref: string): Promise<{ ok: boolean; project?: string | null; error?: string }>;
    };
  }
}
