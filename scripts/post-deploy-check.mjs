#!/usr/bin/env node
// IMP-05: uptime and link checks to run right after a deploy.
//
//   npm run check:deploy                      checks https://app.agentsq.co
//   npm run check:deploy -- https://staging.example.com
//   npm run check:deploy -- --site https://agentsq.co --site https://www.agentsq.co
//
// It only makes GET requests and never signs in. It checks that the public pages load, that
// pages and APIs behind sign-in still refuse a visitor, that the links on the public pages
// work, and (with --site) that the marketing domains answer. Exit code 1 if anything fails,
// so it can gate a deploy script or a CI step.

const args = process.argv.slice(2);
const sites = [];
let base = "https://app.agentsq.co";
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--site") sites.push(args[++i]);
  else if (!args[i].startsWith("--")) base = args[i];
}
base = base.replace(/\/+$/, "");

const results = [];
function record(ok, label, detail = "") {
  results.push({ ok, label, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

async function get(url, init = {}) {
  const started = Date.now();
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000), ...init });
  return { res, ms: Date.now() - started };
}

/** Internal links on a page: same-site paths and absolute URLs on `origin`, no anchors, mailto or files. */
export function extractInternalLinks(html, origin) {
  const out = new Set();
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    const href = m[1].trim();
    if (/^(mailto:|tel:|javascript:)/i.test(href)) continue;
    let url;
    try {
      url = new URL(href, origin + "/");
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    if (/\.(png|jpe?g|svg|ico|webp|gif|css|js|json|txt|xml|woff2?)$/i.test(url.pathname)) continue;
    if (url.pathname.startsWith("/_next/")) continue;
    out.add(url.origin + url.pathname + url.search);
  }
  return [...out];
}

async function expectPage(path, mustContain) {
  try {
    const { res, ms } = await get(base + path);
    const text = await res.text();
    const ok = res.status === 200 && (!mustContain || text.toLowerCase().includes(mustContain.toLowerCase()));
    record(ok, `GET ${path} loads`, `${res.status}, ${ms} ms${ok || !mustContain ? "" : `, missing "${mustContain}"`}`);
    return ok ? text : null;
  } catch (e) {
    record(false, `GET ${path} loads`, e.message);
    return null;
  }
}

/** A visitor with no login must be turned away: a redirect to sign-in for pages, 401 for APIs. */
async function expectGuarded(path, kind) {
  try {
    const { res } = await get(base + path, { redirect: "manual" });
    const loc = res.headers.get("location") ?? "";
    const ok = kind === "api" ? res.status === 401 : res.status >= 300 && res.status < 400 && /\/signin/.test(loc);
    record(ok, `${path} is behind sign-in`, `${res.status}${loc ? ` -> ${loc}` : ""}`);
  } catch (e) {
    record(false, `${path} is behind sign-in`, e.message);
  }
}

async function main() {
  console.log(`Checking ${base}\n`);
  const home = await expectPage("/", "install");
  await expectPage("/signin");
  await expectPage("/request-access");

  // The public sample report is open on purpose; any other client's data must not be.
  await expectPage("/overview?category=cloudinary");
  await expectGuarded("/overview?category=appsflyer", "page");
  await expectGuarded("/fixes?category=appsflyer", "page");
  await expectGuarded("/activation", "page");
  await expectGuarded("/admin/overview", "page");
  await expectGuarded("/api/admin/overview", "api");
  await expectGuarded("/api/fixes/summary", "api");

  // Links on the public pages.
  const origin = new URL(base).origin;
  const pages = [home, await expectPage("/request-access")].filter(Boolean);
  const links = new Set();
  for (const html of pages) for (const l of extractInternalLinks(html, origin)) links.add(l);
  let broken = 0;
  for (const link of links) {
    try {
      const { res } = await get(link, { redirect: "follow" });
      // A page that sends a visitor to sign-in is fine; a 404 or 5xx is not.
      if (res.status >= 400) {
        broken += 1;
        record(false, `link ${link}`, String(res.status));
      }
    } catch (e) {
      broken += 1;
      record(false, `link ${link}`, e.message);
    }
  }
  if (broken === 0) record(true, `all ${links.size} links on the public pages work`);

  for (const site of sites) {
    try {
      const { res, ms } = await get(site);
      const text = await res.text();
      record(res.status === 200 && /install/i.test(text), `${site} answers`, `${res.status}, ${ms} ms`);
    } catch (e) {
      record(false, `${site} answers`, e.message);
    }
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("post-deploy-check.mjs")) {
  main();
}
