/**
 * Returns true if an endpoint subscribed to `patterns` should receive `eventType`.
 * Supports exact matches, a trailing wildcard ("order.*") and a global "*".
 * An empty pattern list means "everything".
 */
export function matchesEventType(patterns: string[], eventType: string): boolean {
  if (patterns.length === 0) return true;
  return patterns.some((p) => {
    if (p === '*') return true;
    if (p.endsWith('.*')) return eventType.startsWith(p.slice(0, -1));
    return p === eventType;
  });
}
