// Shared domain-matching rules used by scripts/ingest.ts and
// scripts/aggregate.ts (and by lib/queries.ts's tag lookups) when deciding
// whether an observed source domain (e.g. "docs.imgix.com") belongs to a
// known entity/domain-hint domain (e.g. "imgix.com").
//
// Rule: a domain matches a configured domain if it's an exact match, or if
// it ends with "." + the configured domain (i.e. is a subdomain of it).
// "notimgix.com" must NOT match "imgix.com" - only a real subdomain boundary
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
 * tag here - the caller should fall through to domain_hints instead.
 */
export function roleToTag(role: string | undefined | null): string | null {
  if (role === "brand") return "yours";
  if (role === "competitor") return "rival";
  if (role === "diy") return "diy";
  return null;
}

// ---------------------------------------------------------------------------
// Built-in source types (developer-first). Used when a domain is neither an
// entity domain nor listed in a category's domain_hints, so every source gets
// a category. Order of checks in classifySourceDomain() is the precedence.
// ---------------------------------------------------------------------------

const SOURCE_TYPE_DOMAINS: [string, string[]][] = [
  [
    "code-host",
    ["github.com", "githubusercontent.com", "github.io", "gitlab.com", "bitbucket.org", "codeberg.org", "sourceforge.net", "huggingface.co"],
  ],
  [
    "package-registry",
    ["npmjs.com", "npmjs.org", "pypi.org", "crates.io", "rubygems.org", "packagist.org", "mvnrepository.com", "nuget.org", "pkg.go.dev", "formulae.brew.sh", "hub.docker.com", "jsr.io", "pub.dev", "cocoapods.org", "libraries.io"],
  ],
  [
    "community",
    ["stackoverflow.com", "stackexchange.com", "serverfault.com", "superuser.com", "reddit.com", "news.ycombinator.com", "ycombinator.com", "dev.to", "discord.com", "quora.com", "lobste.rs", "linkedin.com", "x.com", "twitter.com"],
  ],
  [
    "comparison",
    ["g2.com", "capterra.com", "getapp.com", "trustradius.com", "softwareadvice.com", "alternativeto.net", "producthunt.com", "stackshare.io", "softwaretestinghelp.com", "cloudwards.net", "geekflare.com", "getsmartertools.com", "businessofapps.com", "enterprisenation.com", "trustpilot.com", "gartner.com", "forrester.com", "siblis.com", "fueler.io"],
  ],
  ["video", ["youtube.com", "youtu.be", "vimeo.com", "loom.com"]],
  [
    "blog",
    ["medium.com", "substack.com", "hashnode.dev", "hashnode.com", "wordpress.com", "blogspot.com", "ghost.io", "opensource.com", "lilachbullock.com", "contentsamurai.com", "buildmvpfast.com", "aimadefor.com", "techblogs.com", "imagecomparison.dev"],
  ],
  [
    "news",
    ["techcrunch.com", "venturebeat.com", "theverge.com", "zdnet.com", "infoworld.com", "thenewstack.io", "techradar.com", "pcmag.com", "wired.com", "forbes.com", "businessinsider.com", "arstechnica.com"],
  ],
  [
    "open-source",
    ["apache.org", "cncf.io", "linuxfoundation.org", "eclipse.org", "opentelemetry.io", "prometheus.io", "jaegertracing.io", "falco.org", "cilium.io", "podman-desktop.io", "linuxcontainers.org", "colima.run", "tus.io", "uppy.io", "px.dev", "python.org", "nodejs.org", "kubernetes.io"],
  ],
  [
    "docs",
    ["readthedocs.io", "readthedocs.org", "mozilla.org", "w3.org", "platform.openai.com", "firebase.google.com", "modelcontextprotocol.io", "python.langchain.com", "sdk.vercel.ai", "langgraph.dev", "ai.pydantic.dev", "litellm.vercel.app", "canva.dev"],
  ],
];

// Hostname labels that mark developer/reference documentation. Checked before
// the domain lists so e.g. docs.github.com is Docs, not a code host.
const DOCS_HOST_PREFIX = /^(docs?|developers?|learn|help|support|reference|wiki|kb|manual)\./;
const BLOG_HOST_PREFIX = /^(blog|engineering|medium|news)\./;
const COMMUNITY_HOST_PREFIX = /^(community|forum|forums|discuss|discourse)\./;

/** Fallback type for company/product sites that no rule above recognises. */
export const DEFAULT_SOURCE_TYPE = "vendor";

/** Placeholder hosts agents write into example code; not real pages that were read. */
export function isPlaceholderDomain(domain: string | null | undefined): boolean {
  if (!domain) return false;
  return /^(www\.)?example\d*\.(com|org|net)$/.test(domain) || domain === "localhost" || domain.endsWith(".example.com");
}

/** Tag precedence: entity role, then a category domain hint (an explicit "unclassified" hint counts as unset), then the built-in type. */
export function resolveSourceTag(role: string | undefined | null, hintTag: string | undefined | null, domain: string | null | undefined): string {
  const hint = hintTag && hintTag !== "unclassified" ? hintTag : null;
  return roleToTag(role) ?? hint ?? classifySourceDomain(domain);
}

/** Source type for any domain; never returns "unclassified". */
export function classifySourceDomain(domain: string | null | undefined): string {
  const host = (domain ?? "").replace(/^www\./i, "").toLowerCase();
  if (!host) return DEFAULT_SOURCE_TYPE;
  if (DOCS_HOST_PREFIX.test(host)) return "docs";
  if (COMMUNITY_HOST_PREFIX.test(host)) return "community";
  if (BLOG_HOST_PREFIX.test(host) || /(^|[.-])blogs?([.-]|$)/.test(host)) return "blog";
  for (const [tag, domains] of SOURCE_TYPE_DOMAINS) {
    if (domainMatchesAny(host, domains)) return tag;
  }
  return DEFAULT_SOURCE_TYPE;
}
