// Live web_fetch for the OpenRouter runner (J-08). Before this,
// runner/run-openai.ts answered every fetch with placeholder text, so agents
// planned without reading anything. Search is OpenRouter's own tool
// (lib/openrouterSearch.ts).
//
// Fetch opens the live page, follows redirects itself so every hop is
// checked, and reduces HTML to text with the same htmlToText the experiment
// runner uses.

import { PAGE_CHAR_LIMIT, htmlToText } from "./experiments";

export const FETCH_TIMEOUT_MS = 15000;
export const MAX_REDIRECTS = 5;
export const USER_AGENT = "Mozilla/5.0 (compatible; AgentSq-runner/1.0; +https://agentsq.co)";

type FetchImpl = typeof fetch;

export interface PageResult {
  /** Text handed to the model: the page, or a bracketed note on failure. */
  text: string;
  /** The URL that was finally read, after redirects. */
  finalUrl: string;
  title?: string;
  status?: number;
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

function failed(url: string, finalUrl: string, error: string, status?: number): PageResult {
  return { text: `[Fetch failed for ${url}: ${error}]`, finalUrl, error, ...(status ? { status } : {}) };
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
        headers: { "user-agent": USER_AGENT, accept: "text/html,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.5" },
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
    const textual = type === "" || type.includes("html") || type.startsWith("text/") || type.includes("json") || type.includes("xml") || type.includes("markdown");
    if (!textual) return failed(url, current, `not a text page (${type.split(";")[0]})`, response.status);

    const body = await response.text();
    if (type.includes("html") || (type === "" && /<html[\s>]/i.test(body))) {
      return { text: htmlToText(body) || "[The page has no readable text.]", finalUrl: current, title: pageTitle(body), status: response.status };
    }
    return { text: body.slice(0, PAGE_CHAR_LIMIT), finalUrl: current, status: response.status };
  }
  return failed(url, current, `more than ${MAX_REDIRECTS} redirects`);
}
