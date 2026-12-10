import assert from "node:assert/strict";
import test from "node:test";
import { PAGE_CHAR_LIMIT } from "./experiments";
import { ACCEPT_HEADER, BRAVE_SEARCH_URL, blockedPageReason, braveSearch, fetchPage, formatSearchResults, unfetchableReason } from "./webTools";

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
    contentType: "text/html",
  });
  assert.equal(calls[0].init?.redirect, "manual");
});

test("pages are requested Markdown first, like Claude Code, and the served type is recorded", async () => {
  const { impl, calls } = fakeFetch({
    "https://docs.example.com/start": () => new Response("# Start\n\nnpm i example", { headers: { "content-type": "text/markdown; charset=utf-8" } }),
  });
  const page = await fetchPage("https://docs.example.com/start", impl);
  assert.equal((calls[0].init?.headers as Record<string, string>).accept, ACCEPT_HEADER);
  assert.ok(ACCEPT_HEADER.startsWith("text/markdown"));
  assert.equal(page.contentType, "text/markdown");
  assert.equal(page.text, "# Start\n\nnpm i example");
  assert.equal(page.error, undefined);
});

test("a bot check, consent wall or script-only shell answering 200 is blocked, not read", async () => {
  const { impl } = fakeFetch({
    "https://cf.example/": () => html('<html><head><title>Just a moment...</title></head><body><script src="https://challenges.cloudflare.com/x.js"></script>Checking your browser</body></html>'),
    "https://consent.example/": () => html("<html><body><main><p>We use cookies. Accept all or reject all to continue.</p></main></body></html>"),
    "https://spa.example/": () => html('<html><body><div id="root"></div><script src="/app.js"></script></body></html>'),
    "https://empty.example/": () => html("<html><body></body></html>"),
  });
  const cf = await fetchPage("https://cf.example/", impl);
  assert.equal(cf.error, "blocked by a bot check (HTTP 200)");
  assert.equal(cf.status, 200);
  assert.equal(cf.text, "[Fetch failed for https://cf.example/: blocked by a bot check (HTTP 200)]");
  assert.equal((await fetchPage("https://consent.example/", impl)).error, "blocked by a cookie or consent wall (HTTP 200)");
  assert.equal((await fetchPage("https://spa.example/", impl)).error, "no readable text without JavaScript");
  assert.equal((await fetchPage("https://empty.example/", impl)).error, "the page has no readable text");
});

test("a long real page that mentions cookies or embeds a CAPTCHA still counts as read", () => {
  const article = "Cloudinary transforms images on the fly. ".repeat(60);
  assert.equal(blockedPageReason(`<main><p>${article}</p><div class="g-recaptcha"></div></main>`, article), null);
  const short = "Upload API reference. We use cookies to improve the docs. ".repeat(4) + "x".repeat(400);
  assert.equal(blockedPageReason(`<main><p>${short}</p></main>`, short), null);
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
