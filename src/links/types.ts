export interface LinkConfig {
  trackers: Record<string, string>;
  prs: { byRepo: Record<string, string>; default?: string };
}

export type PrRef = number | string | { url?: string; number?: number | string } | null | undefined;
