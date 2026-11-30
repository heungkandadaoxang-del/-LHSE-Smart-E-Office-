export const DEFAULT_MAX_RECENT_SEARCHES = 5;

export function recordRecentSearch(
  existing: readonly string[],
  rawTerm: string,
  maxItems: number = DEFAULT_MAX_RECENT_SEARCHES,
): string[] {
  const normalized = rawTerm.trim();
  if (!normalized || maxItems <= 0) {
    return [...existing];
  }

  const lower = normalized.toLowerCase();
  const deduped = existing.filter((item) => item.toLowerCase() !== lower);
  return [normalized, ...deduped].slice(0, maxItems);
}

export function removeRecentSearch(
  existing: readonly string[],
  termToRemove: string,
): string[] {
  return existing.filter((item) => item !== termToRemove);
}
