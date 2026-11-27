// Matches a vendor name as an agent wrote it ("Canva Connect API") to a
// category entity, by name, alias or domain. Shared by scripts/ingest.ts and
// the stack-profile metrics (lib/profileMetrics.ts).

/** Escapes a string for use inside a \b...\b word-boundary regex. */
function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface MatchableEntity {
  id: string;
  name: string;
  domains: string[];
  aliases: string[];
}

export function buildEntityMatcher(entities: MatchableEntity[]) {
  // Longest alias first so e.g. "Cloudinary AI" beats "Cloudinary" when both
  // are configured as aliases of different entities.
  const candidates: { entityId: string; alias: string }[] = [];
  for (const e of entities) {
    const names = [e.name, ...e.aliases];
    for (const alias of names) {
      if (alias && alias.trim()) {
        candidates.push({ entityId: e.id, alias: alias.trim() });
      }
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);

  const domainToEntity = new Map<string, string>();
  for (const e of entities) {
    for (const d of e.domains) {
      domainToEntity.set(d.replace(/^www\./i, "").toLowerCase(), e.id);
    }
  }

  return function match(rawName: string): string | null {
    const needle = rawName.trim();
    if (!needle) return null;
    const lowerNeedle = needle.toLowerCase();

    // 1. exact case-insensitive match on name/alias
    for (const c of candidates) {
      if (c.alias.toLowerCase() === lowerNeedle) return c.entityId;
    }

    // 2. raw name contains an alias as a whole word (case-insensitive)
    for (const c of candidates) {
      const re = new RegExp(`\\b${escapeRegExp(c.alias)}\\b`, "i");
      if (re.test(needle)) return c.entityId;
    }

    // 3. raw name looks like a domain / contains a known domain
    for (const [domain, entityId] of domainToEntity) {
      if (lowerNeedle.includes(domain)) return entityId;
    }

    return null;
  };
}
