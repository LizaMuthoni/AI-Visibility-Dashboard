import assert from "node:assert/strict";
import test from "node:test";
import type { SessionSource } from "./types";
import { UNKNOWN_QUERY_URL, addSearchActivity, searchActivity } from "./openrouterSearch";

test("reads the search count and cited pages from a chat completion", () => {
  const activity = searchActivity({
    usage: { server_tool_use_details: { tool_calls_requested: 2, tool_calls_executed: 2, web_search_requests: 2 } },
    choices: [
      {
        message: {
          annotations: [
            { type: "url_citation", url_citation: { url: "https://www.mux.com/docs", title: "Mux docs", start_index: 0, end_index: 10 } },
            { type: "url_citation", url_citation: { url: "https://www.mux.com/docs", title: "Mux docs" } },
            { type: "file", file: {} },
            { type: "url_citation", url_citation: { url: "https://cloudinary.com/video" } },
          ],
        },
      },
    ],
  });
  assert.deepEqual(activity, {
    searches: 2,
    citations: [{ url: "https://www.mux.com/docs", title: "Mux docs" }, { url: "https://cloudinary.com/video" }],
  });
});

test("a response with no search usage or annotations has no activity", () => {
  assert.deepEqual(searchActivity({ choices: [{ message: {} }] }), { searches: 0, citations: [] });
  assert.deepEqual(searchActivity({ usage: { server_tool_use_details: { web_search_requests: "x" } } }), { searches: 0, citations: [] });
});

test("searches are recorded without a query, and cited pages are marked cited", () => {
  const sources: SessionSource[] = [{ url: "https://www.mux.com/docs", kind: "fetch", title: "Mux docs" }];
  addSearchActivity(sources, { searches: 2, citations: [{ url: "https://www.mux.com/docs" }, { url: "https://cloudinary.com/video", title: "Cloudinary" }] });
  assert.deepEqual(sources, [
    { url: "https://www.mux.com/docs", kind: "fetch", title: "Mux docs", cited_in_answer: true },
    { url: UNKNOWN_QUERY_URL, kind: "search", used_for: "OpenRouter web search; the query text isn't returned" },
    { url: UNKNOWN_QUERY_URL, kind: "search", used_for: "OpenRouter web search; the query text isn't returned" },
    { url: "https://cloudinary.com/video", kind: "fetch", title: "Cloudinary", used_for: "web search result cited in the answer", cited_in_answer: true },
  ]);
});
