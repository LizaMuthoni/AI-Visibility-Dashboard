// Live web_fetch for the OpenRouter runner (J-08). Before this,
// runner/run-openai.ts answered every fetch with placeholder text, so agents
// planned without reading anything. Search is OpenRouter's own tool
// (lib/openrouterSearch.ts).
//
// Fetch opens the live page, follows redirects itself so every hop is
// checked, and reduces HTML to text with the same htmlToText the experiment
// runner uses.
//
// Fetch asks for Markdown first, as Claude Code's WebFetch does, so sites that
// serve agents Markdown give the runner what they give real agents (J-29).
// A bot or consent check that comes back as HTTP 200 counts as blocked, not
// read, and so does a page with no readable text without JavaScript.

import { PAGE_CHAR_LIMIT, htmlToText } from "./experiments";

export const FETCH_TIMEOUT_MS = 15000;
export const MAX_REDIRECTS = 5;
export const USER_AGENT = "Mozilla/5.0 (compatible; AgentSq-runner/1.0; +https://agentsq.co)";
/** Claude Code 2.1's WebFetch order: Markdown, then HTML, then anything. */
export const ACCEPT_HEADER = "text/markdown, text/html, */*";
/** Readable text shorter than this, from a page that loads scripts, means a JavaScript-only shell. */
export const MIN_READABLE_CHARS = 200;

type FetchImpl = typeof fetch;

export interface PageResult {
  /** Text handed to the model: the page, or a bracketed note on failure. */
  text: string;
  /** The URL that was finally read, after redirects. */
  finalUrl: string;
  title?: string;
  status?: number;
  /** The media type the server sent, e.g. "text/markdown". */
  contentType?: string;
  error?: string;
}

/** Tag-free text for a page title. */
function stripTags(text: string): string {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}

// Hosts an agent must not reach from the runner: loopback, private ranges,
// link-local (cloud metadata) and anything without a public suffix. Literal
// addresses only; a public name that resolves to a private address is not
// caught here.
function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (!host.includes(".") && !host.includes(":")) return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (host.includes(":")) {
    return host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host.startsWith("::ffff:");
  }
  return false;
}

/** Why a URL can't be fetched, or null when it can. */
export function unfetchableReason(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "not a valid URL";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return `${url.protocol} URLs can't be fetched`;
  if (isBlockedHost(url.hostname)) return "private or local addresses can't be fetched";
  return null;
}

function pageTitle(html: string): string | undefined {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  return title ? stripTags(title).replace(/\s+/g, " ") || undefined : undefined;
}

function failed(url: string, finalUrl: string, error: string, status?: number, contentType?: string): PageResult {
  return { text: `[Fetch failed for ${url}: ${error}]`, finalUrl, error, ...(status ? { status } : {}), ...(contentType ? { contentType } : {}) };
}

// Pages that answer 200 but are a check, not the content: Cloudflare,
// Akamai, PerimeterX, DataDome, Imperva and plain CAPTCHAs.
const CHALLENGE_MARKERS: [RegExp, string][] = [
  [/<title>\s*(just a moment|attention required|please wait|verifying you are human|access denied)\b/i, "a bot check"],
  [/challenges\.cloudflare\.com|cf-browser-verification|cf_chl_opt|_cf_chl/i, "a bot check (Cloudflare)"],
  [/captcha-delivery\.com|px-captcha|_Incapsula_Resource|perimeterx/i, "a bot check"],
  [/g-recaptcha|hcaptcha\.com|cf-turnstile/i, "a CAPTCHA"],
  [/enable javascript and cookies to continue/i, "a bot check"],
];
const CONSENT_WORDS = /\b(cookies?|consent|privacy (settings|preferences)|accept all|reject all)\b/i;

/** Why a 200 HTML page isn't the content, or null when it is. */
export function blockedPageReason(html: string, text: string): string | null {
  // Real pages can embed a CAPTCHA widget (a sign-up form); only short pages count.
  if (text.length < 2000) {
    for (const [pattern, what] of CHALLENGE_MARKERS) if (pattern.test(html)) return `blocked by ${what} (HTTP 200)`;
    if (text.length < 600 && CONSENT_WORDS.test(text)) return "blocked by a cookie or consent wall (HTTP 200)";
  }
  if (text.length < MIN_READABLE_CHARS && /<script[\s>]/i.test(html)) return "no readable text without JavaScript";
  return null;
}

export async function fetchPage(url: string, fetchImpl: FetchImpl = fetch): Promise<PageResult> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const reason = unfetchableReason(current);
    if (reason) return failed(url, current, reason);

    let response: Response;
    try {
      response = await fetchImpl(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { "user-agent": USER_AGENT, accept: ACCEPT_HEADER },
      });
    } catch (err) {
      return failed(url, current, err instanceof Error ? err.message : String(err));
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return failed(url, current, `HTTP ${response.status} without a location`, response.status);
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok) return failed(url, current, `HTTP ${response.status}`, response.status);

    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    const contentType = type.split(";")[0].trim() || undefined;
    const textual = type === "" || type.includes("html") || type.startsWith("text/") || type.includes("json") || type.includes("xml") || type.includes("markdown");
    if (!textual) return failed(url, current, `not a text page (${contentType})`, response.status, contentType);

    const body = await response.text();
    if (type.includes("html") || (type === "" && /<html[\s>]/i.test(body))) {
      const text = htmlToText(body);
      const blocked = blockedPageReason(body, text) ?? (text ? null : "the page has no readable text");
      if (blocked) return failed(url, current, blocked, response.status, contentType);
      return { text, finalUrl: current, title: pageTitle(body), status: response.status, ...(contentType ? { contentType } : {}) };
    }
    return { text: body.slice(0, PAGE_CHAR_LIMIT), finalUrl: current, status: response.status, ...(contentType ? { contentType } : {}) };
  }
  return failed(url, current, `more than ${MAX_REDIRECTS} redirects`);
}
