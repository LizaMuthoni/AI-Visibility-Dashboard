import assert from "node:assert/strict";
import test from "node:test";
import { PAGE_CHAR_LIMIT } from "./experiments";
import { BRAVE_SEARCH_URL, braveSearch, fetchPage, formatSearchResults, unfetchableReason } from "./webTools";

/** A fetch stand-in that answers from a table of URL -> response and
 *  records every request it was given. */
function fakeFetch(routes: Record<string, () => Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes[url];
    if (!route) throw new Error(`unexpected request to ${url}`);
    return route();
  }) as typeof fetch;
  return { impl, calls };
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

test("search sends the query and key to Brave and returns clean results", async () => {
  const expected = `${BRAVE_SEARCH_URL}?q=video+api+for+next.js&count=10`;
  const { impl, calls } = fakeFetch({
    [expected]: () =>
      Response.json({
        web: {
          results: [
            { title: "Mux <strong>Video</strong> API", url: "https://www.mux.com/", description: "Video for <strong>developers</strong> &amp; teams" },
            { title: "No URL", description: "dropped" },
            { title: "Cloudinary", url: "https://cloudinary.com/video", description: "" },
          ],
        },
      }),
  });
  const result = await braveSearch("video api for next.js", "test-key", impl);
  assert.equal(calls[0].url, expected);
  assert.equal((calls[0].init?.headers as Record<string, string>)["x-subscription-token"], "test-key");
  assert.deepEqual(result, {
    results: [
      { title: "Mux Video API", url: "https://www.mux.com/", description: "Video for developers & teams" },
      { title: "Cloudinary", url: "https://cloudinary.com/video", description: "" },
    ],
  });
  assert.equal(
    formatSearchResults("video api for next.js", result),
    "1. Mux Video API\n   https://www.mux.com/\n   Video for developers & teams\n\n2. Cloudinary\n   https://cloudinary.com/video"
  );
});

test("a failed or empty search tells the model so instead of inventing results", async () => {
  const { impl } = fakeFetch({ [`${BRAVE_SEARCH_URL}?q=x&count=10`]: () => new Response("quota", { status: 429 }) });
  const failed = await braveSearch("x", "k", impl);
  assert.deepEqual(failed, { results: [], error: "Brave Search HTTP 429" });
  assert.equal(formatSearchResults("x", failed), '[Search failed for "x": Brave Search HTTP 429]');
  assert.equal(formatSearchResults("y", { results: [] }), 'No results for "y".');

  const offline = (async () => {
    throw new Error("getaddrinfo ENOTFOUND");
  }) as typeof fetch;
  assert.deepEqual(await braveSearch("x", "k", offline), { results: [], error: "getaddrinfo ENOTFOUND" });
});

test("a fetched HTML page comes back as text with its title", async () => {
  const { impl, calls } = fakeFetch({
    "https://cloudinary.com/documentation/video": () =>
      html(
        "<html><head><title>Video &amp; streaming | Cloudinary</title></head><body><nav>Menu</nav><main><h1>Upload video</h1><p>Run <code>npm install cloudinary</code>.</p></main></body></html>"
      ),
  });
  const page = await fetchPage("https://cloudinary.com/documentation/video", impl);
  assert.deepEqual(page, {
    text: "Upload video\nRun npm install cloudinary.",
    finalUrl: "https://cloudinary.com/documentation/video",
    title: "Video & streaming | Cloudinary",
    status: 200,
  });
  assert.equal(calls[0].init?.redirect, "manual");
});

test("plain text and JSON are passed through, cut to the page limit", async () => {
  const long = "a".repeat(PAGE_CHAR_LIMIT + 50);
  const { impl } = fakeFetch({
    "https://example.com/llms.txt": () => new Response(long, { headers: { "content-type": "text/plain" } }),
    "https://registry.npmjs.org/cloudinary": () => Response.json({ name: "cloudinary" }),
  });
  assert.equal((await fetchPage("https://example.com/llms.txt", impl)).text.length, PAGE_CHAR_LIMIT);
  assert.equal((await fetchPage("https://registry.npmjs.org/cloudinary", impl)).text, '{"name":"cloudinary"}');
});

test("redirects are followed and each hop is checked", async () => {
  const { impl } = fakeFetch({
    "http://cloudinary.com/video": () => new Response(null, { status: 301, headers: { location: "https://cloudinary.com/video" } }),
    "https://cloudinary.com/video": () => new Response(null, { status: 302, headers: { location: "/products/video" } }),
    "https://cloudinary.com/products/video": () => html("<main><p>Video API</p></main>"),
  });
  const page = await fetchPage("http://cloudinary.com/video", impl);
  assert.equal(page.finalUrl, "https://cloudinary.com/products/video");
  assert.equal(page.text, "Video API");

  const sneaky = fakeFetch({
    "https://evil.example/": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }),
  });
  const blocked = await fetchPage("https://evil.example/", sneaky.impl);
  assert.equal(blocked.error, "private or local addresses can't be fetched");
  assert.equal(sneaky.calls.length, 1, "the metadata address is never requested");

  const loop = fakeFetch({ "https://loop.example/": () => new Response(null, { status: 302, headers: { location: "https://loop.example/" } }) });
  assert.equal((await fetchPage("https://loop.example/", loop.impl)).error, "more than 5 redirects");
});

test("failures become a bracketed note the agent can read", async () => {
  const { impl } = fakeFetch({
    "https://example.com/missing": () => html("Not found", 404),
    "https://example.com/guide.pdf": () => new Response("%PDF", { headers: { "content-type": "application/pdf" } }),
  });
  assert.deepEqual(await fetchPage("https://example.com/missing", impl), {
    text: "[Fetch failed for https://example.com/missing: HTTP 404]",
    finalUrl: "https://example.com/missing",
    error: "HTTP 404",
    status: 404,
  });
  assert.equal((await fetchPage("https://example.com/guide.pdf", impl)).error, "not a text page (application/pdf)");
  assert.equal((await fetchPage("not a url", impl)).text, "[Fetch failed for not a url: not a valid URL]");
});

test("only public http and https addresses can be fetched", () => {
  assert.equal(unfetchableReason("https://cloudinary.com/docs"), null);
  assert.equal(unfetchableReason("http://93.184.216.34/"), null);
  for (const url of [
    "http://localhost:3000/",
    "http://127.0.0.1/",
    "http://10.0.0.5/",
    "http://172.20.1.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest",
    "http://[::1]/",
    "http://intranet/",
    "http://printer.local/",
  ]) {
    assert.equal(unfetchableReason(url), "private or local addresses can't be fetched", url);
  }
  assert.equal(unfetchableReason("file:///etc/passwd"), "file: URLs can't be fetched");
});
