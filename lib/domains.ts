// Shared domain-matching rules used by scripts/ingest.ts and
// scripts/aggregate.ts (and by lib/queries.ts's tag lookups) when deciding
// whether an observed source domain (e.g. "docs.imgix.com") belongs to a
// known entity/domain-hint domain (e.g. "imgix.com").
//
// Rule: a domain matches a configured domain if it's an exact match, or if
// it ends with "." + the configured domain (i.e. is a subdomain of it).
// "notimgix.com" must NOT match "imgix.com" — only a real subdomain boundary
// counts.

export function domainMatchesKey(domain: string, key: string): boolean {
  if (!domain || !key) return false;
  return domain === key || domain.endsWith(`.${key}`);
}

/**
 * Looks up `domain` against a Map keyed by configured domains, accepting
 * exact matches and subdomain matches. When more than one configured domain
 * matches (e.g. both "amazon.com" and "aws.amazon.com" are configured), the
 * longest (most specific) key wins.
 */
export function findDomainMatch<T>(domain: string, map: Map<string, T>): T | undefined {
  if (!domain) return undefined;
  const exact = map.get(domain);
  if (exact !== undefined) return exact;

  let bestKey: string | null = null;
  let bestValue: T | undefined;
  for (const [key, value] of map) {
    if (domainMatchesKey(domain, key)) {
      if (bestKey === null || key.length > bestKey.length) {
        bestKey = key;
        bestValue = value;
      }
    }
  }
  return bestValue;
}

/** True if `domain` equals or is a subdomain of any domain in `keys`. */
export function domainMatchesAny(domain: string, keys: Iterable<string>): boolean {
  if (!domain) return false;
  for (const key of keys) {
    if (domainMatchesKey(domain, key)) return true;
  }
  return false;
}

/**
 * Maps an entity role to the domain tag it produces when a source domain
 * matches that entity's domains. 'platform' (and any other role) produces no
 * tag here — the caller should fall through to domain_hints instead.
 */
export function roleToTag(role: string | undefined | null): string | null {
  if (role === "brand") return "yours";
  if (role === "competitor") return "rival";
  if (role === "diy") return "diy";
  return null;
}
