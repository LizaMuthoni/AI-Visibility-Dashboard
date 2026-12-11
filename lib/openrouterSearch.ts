// Web search for the OpenRouter runner through OpenRouter's own search tool,
// in place of the Brave Search API (no second key or account). The model
// decides when and what to search, as with the old web_search function, and
// OpenRouter runs the search inside the request: the provider's own search
// for OpenAI, Anthropic, xAI and Perplexity models, Exa for the rest
// (DeepSeek). web_fetch stays ours (lib/webTools.ts).
//
// What comes back differs from Brave: OpenRouter reports how many searches
// ran and the result pages the answer cites (url_citation annotations), but
// not the query text. Searches are recorded without a query, so the Searches
// view counts only sessions that have one (the CLI agents and older runs).
//
// Pure, so the runner and the tests read responses the same way.

import type { SessionSource } from "./types";

export const SEARCH_RESULT_COUNT = 10;

export const WEB_SEARCH_BACKEND = "openrouter:web_search (engine auto: the provider's native search, Exa otherwise)";

/** The server tool, passed in `tools` next to the function tools. */
export const OPENROUTER_WEB_SEARCH_TOOL = {
  type: "openrouter:web_search",
  parameters: { max_results: SEARCH_RESULT_COUNT },
} as const;

/** The url recorded for a search whose query OpenRouter doesn't return. */
export const UNKNOWN_QUERY_URL = "search:";

export interface SearchActivity {
  /** Searches OpenRouter ran during the request. */
  searches: number;
  /** Result pages the answer cites, in order, without repeats. */
  citations: { url: string; title?: string }[];
}

interface ResponseLike {
  usage?: unknown;
  choices?: { message?: { annotations?: unknown } }[];
}

/** Reads the searches and cited result pages from one chat completion. */
export function searchActivity(response: ResponseLike): SearchActivity {
  const details = (response.usage as { server_tool_use_details?: { web_search_requests?: unknown } } | undefined)?.server_tool_use_details;
  const count = Number(details?.web_search_requests ?? 0);
  const annotations = response.choices?.[0]?.message?.annotations;
  const citations: SearchActivity["citations"] = [];
  const seen = new Set<string>();
  for (const a of Array.isArray(annotations) ? annotations : []) {
    const c = (a as { type?: string; url_citation?: { url?: unknown; title?: unknown } }).type === "url_citation" ? (a as { url_citation?: { url?: unknown; title?: unknown } }).url_citation : undefined;
    if (typeof c?.url !== "string" || !c.url || seen.has(c.url)) continue;
    seen.add(c.url);
    citations.push({ url: c.url, ...(typeof c.title === "string" && c.title ? { title: c.title } : {}) });
  }
  return { searches: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0, citations };
}

/** Adds one request's search activity to a session's sources: a search row
 *  per search, and each cited result page, marked as cited. A page the agent
 *  already opened with web_fetch is marked cited instead of added again. */
export function addSearchActivity(sources: SessionSource[], activity: SearchActivity): void {
  for (let i = 0; i < activity.searches; i++) {
    sources.push({ url: UNKNOWN_QUERY_URL, kind: "search", used_for: "OpenRouter web search; the query text isn't returned" });
  }
  for (const c of activity.citations) {
    const opened = sources.find((s) => s.kind === "fetch" && s.url === c.url);
    if (opened) {
      opened.cited_in_answer = true;
      continue;
    }
    sources.push({ url: c.url, kind: "fetch", ...(c.title ? { title: c.title } : {}), used_for: "web search result cited in the answer", cited_in_answer: true });
  }
}
