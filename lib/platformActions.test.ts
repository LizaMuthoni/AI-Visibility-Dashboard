import assert from "node:assert/strict";
import test from "node:test";
import { computePlatformActions, type Installed, type Owner, type PlatformContext, type PlatformRead } from "./platformActions";

const BRAND: Owner = { id: "appsflyer", name: "AppsFlyer", role: "brand" };
const BRANCH: Owner = { id: "branch", name: "Branch", role: "competitor" };
const ADJUST: Owner = { id: "adjust", name: "Adjust", role: "competitor" };

const SITES: Record<string, Owner> = { "appsflyer.com": BRAND, "dev.appsflyer.com": BRAND, "branch.io": BRANCH, "help.branch.io": BRANCH, "adjust.com": ADJUST };
const PACKAGES: Record<string, Owner> = {
  "github:appsflyersdk": BRAND,
  "github:branchmetrics/react-native-branch-deep-linking-attribution": BRANCH,
  "npm:react-native-branch": BRANCH,
  "npm:react-native-appsflyer": BRAND,
};

function ctx(installed: Record<string, Installed | null>, totalSessions: number): PlatformContext {
  return {
    brand: { id: BRAND.id, name: BRAND.name },
    totalSessions,
    installed: new Map(Object.entries(installed)),
    ownerOfDomain: (d) => SITES[d] ?? null,
    ownerOfPackage: (r, p) => PACKAGES[`${r}:${p}`] ?? PACKAGES[`${r}:${p.split("/")[0]}`] ?? null,
    otherGroup: () => ({ id: "docs", name: "Docs & references" }),
  };
}

const read = (session_id: string, url: string): PlatformRead => ({ session_id, url, domain: new URL(url).hostname.replace(/^www\./, "") });
const branch: Installed = { entity_id: "branch", name: "Branch" };
const appsflyer: Installed = { entity_id: "appsflyer", name: "AppsFlyer" };

test("GitHub ranks first when it's read most, and says the rival's repos were read and the brand's weren't", () => {
  const reads = [
    read("s1", "https://github.com/BranchMetrics/react-native-branch-deep-linking-attribution"),
    read("s2", "https://github.com/BranchMetrics/react-native-branch-deep-linking-attribution/blob/master/README.md"),
    read("s3", "https://github.com/BranchMetrics/react-native-branch-deep-linking-attribution"),
    read("s1", "https://stackoverflow.com/questions/1/deferred-deep-link"),
  ];
  const [gh, so] = computePlatformActions(reads, ctx({ s1: branch, s2: branch, s3: null }, 4));

  assert.equal(gh.name, "GitHub");
  assert.equal(gh.n_sessions, 3);
  assert.equal(gh.pct_sessions, 0.75);
  assert.equal(gh.brand_sessions, 0);
  assert.deepEqual(gh.top_rival, { name: "Branch", n_sessions: 3 });
  assert.deepEqual(gh.installed_after, [
    { name: "Branch", count: 2, is_brand: false },
    { name: "Nothing installed", count: 1, is_brand: false },
  ]);
  assert.match(gh.action, /Branch's pages in 3 sessions, yours in none/);
  assert.match(gh.action, /Publish AppsFlyer on GitHub/);

  assert.equal(so.name, "Stack Overflow");
  assert.equal(so.brand_sessions, null, "community pages have no known owner");
  assert.match(so.action, /installed Branch most often/);
});

test("a session counts once per platform, however many of its pages were read", () => {
  const reads = [
    read("s1", "https://www.npmjs.com/package/react-native-branch"),
    read("s1", "https://www.npmjs.com/package/react-native-appsflyer"),
    read("s2", "https://www.npmjs.com/package/react-native-appsflyer"),
  ];
  const [npm] = computePlatformActions(reads, ctx({ s1: appsflyer, s2: branch }, 2));
  assert.equal(npm.n_sessions, 2);
  assert.equal(npm.brand_sessions, 2);
  assert.equal(npm.brand_installed_pct, 0.5);
  assert.match(npm.action, /Agents read your npm pages in 2 sessions but installed AppsFlyer in 50% of them/);
  assert.match(npm.action, /npmjs\.com\/package\/react-native-appsflyer/, "points at the brand's own page");
});

test("vendor sites split into Your site and Competitor sites", () => {
  const reads = [
    read("s1", "https://dev.appsflyer.com/hc/docs/react-native-plugin"),
    read("s2", "https://dev.appsflyer.com/hc/docs/react-native-plugin"),
    read("s1", "https://help.branch.io/developers-hub/docs/react-native"),
    read("s3", "https://www.adjust.com/blog/deep-linking"),
  ];
  const out = computePlatformActions(reads, ctx({ s1: branch, s2: appsflyer, s3: null }, 3));
  const yours = out.find((p) => p.kind === "yours")!;
  const rivals = out.find((p) => p.kind === "rivals")!;

  assert.equal(yours.name, "Your site");
  assert.equal(yours.brand_installed_pct, 0.5);
  assert.match(yours.action, /Agents read your site in 2 sessions but installed AppsFlyer in 50% of them/);
  assert.match(yours.action, /dev\.appsflyer\.com\/hc\/docs\/react-native-plugin/);

  assert.equal(rivals.name, "Competitor sites");
  assert.equal(rivals.n_sessions, 2);
  assert.equal(rivals.top_rival?.n_sessions, 1);
  assert.match(rivals.action, /then installed Branch 1 time/);
  assert.match(rivals.action, /^Agents read competitor sites in 2 sessions/);
  assert.equal(yours.brand_sessions, null);
  assert.equal(rivals.brand_sessions, null);
});

test("pages on no known platform fall into their source-type group, and the list is capped", () => {
  const reads = Array.from({ length: 9 }, (_, i) => read(`s${i}`, `https://docs.example-${i}.io/guide`));
  const out = computePlatformActions(reads, ctx({}, 9), 3);
  assert.equal(out.length, 1, "all nine share the Docs & references group");
  assert.equal(out[0].name, "Docs & references");
  assert.equal(out[0].n_sessions, 9);
  assert.equal(out[0].brand_installed_pct, 0);

  const many = ["github.com/a/b", "www.npmjs.com/package/x", "stackoverflow.com/q/1", "reddit.com/r/x", "youtube.com/watch?v=1"].map((u, i) => read(`t${i}`, `https://${u}`));
  assert.equal(computePlatformActions(many, ctx({}, 5), 3).length, 3);
});

test("ties go to the platform where the brand is installed least", () => {
  const reads = [read("s1", "https://stackoverflow.com/q/1"), read("s2", "https://www.reddit.com/r/reactnative/x")];
  const out = computePlatformActions(reads, ctx({ s1: appsflyer, s2: branch }, 2));
  assert.deepEqual(out.map((p) => p.name), ["Reddit", "Stack Overflow"]);
});
