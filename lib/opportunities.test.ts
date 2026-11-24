import assert from "node:assert/strict";
import test from "node:test";
import {
  candidateToFix,
  confidenceFor,
  generateFixCandidates,
  normalizeUrl,
  wilsonLower,
  type CandidateInput,
  type CandidateMention,
  type CandidateSession,
  type CandidateSource,
} from "./opportunities";

const ENTITIES = [
  { id: "cloudinary", name: "Cloudinary", role: "brand", domains: ["cloudinary.com"] },
  { id: "mux", name: "Mux", role: "competitor", domains: ["mux.com"] },
  { id: "imgix", name: "imgix", role: "competitor", domains: ["imgix.com"] },
];

/** Builds a study from one line per session: who won, who else was named,
 *  and what the agent read and searched. */
function study(
  rows: {
    id: string;
    vertical?: string;
    winner?: string;
    named?: { id: string; framing: string; reason?: string }[];
    reads?: string[];
    searches?: string[];
    runner?: string;
    outcome?: Partial<CandidateSession>;
  }[],
  extra: Partial<CandidateInput> = {}
): CandidateInput {
  const sessions: CandidateSession[] = [];
  const mentions: CandidateMention[] = [];
  const sources: CandidateSource[] = [];
  for (const r of rows) {
    sessions.push({
      session_id: r.id,
      question_id: `${r.vertical ?? "video"}-q${r.id.length % 3}`,
      vertical: r.vertical ?? "video",
      runner: r.runner ?? "openai-sdk",
      ...r.outcome,
    });
    let position = 1;
    if (r.winner) mentions.push({ session_id: r.id, entity_id: r.winner, raw_name: r.winner, position: position++, framing: "recommended" });
    for (const n of r.named ?? []) {
      mentions.push({ session_id: r.id, entity_id: n.id, raw_name: n.id, position: position++, framing: n.framing, reason: n.reason });
    }
    for (const url of r.reads ?? []) sources.push({ session_id: r.id, kind: "fetch", url, domain: new URL(url).hostname });
    for (const q of r.searches ?? []) sources.push({ session_id: r.id, kind: "search", url: `search: ${q}`, domain: null, query: q });
  }
  return {
    brand: { id: "cloudinary", name: "Cloudinary", domains: ["cloudinary.com"] },
    entities: ENTITIES,
    tagFor: (domain) =>
      domain.endsWith("g2.com")
        ? { tag: "your-listing", label: null }
        : domain.endsWith("developer.mozilla.org")
        ? { tag: "standard", label: null }
        : null,
    verticalNames: { video: "Video API", images: "Image API" },
    sessions,
    mentions,
    sources,
    fixes: [],
    ...extra,
  };
}

const ids = (input: CandidateInput) => generateFixCandidates(input).candidates.map((c) => c.id);

test("the Wilson lower bound is cautious with few sessions", () => {
  assert.equal(wilsonLower(0, 0), 0);
  assert.ok(wilsonLower(3, 3) < 0.5, "3 of 3 is weak evidence");
  assert.ok(wilsonLower(30, 30) > 0.85);
  assert.ok(wilsonLower(5, 10) < wilsonLower(50, 100));
  assert.deepEqual(confidenceFor(3, 3).level, "low");
  assert.deepEqual(confidenceFor(6, 8).level, "medium");
  assert.deepEqual(confidenceFor(12, 12).level, "high");
});

test("page URLs are compared without www, slashes, query strings or fragments", () => {
  assert.equal(normalizeUrl("https://www.Cloudinary.com/products/video/?utm=x#top"), "cloudinary.com/products/video");
  assert.equal(normalizeUrl("https://cloudinary.com"), "cloudinary.com/");
  assert.equal(normalizeUrl("not a url "), "not a url");
});

test("a brand page that is read and then loses becomes a candidate", () => {
  const page = "https://cloudinary.com/products/video";
  const input = study([
    { id: "s1", winner: "mux", reads: [page] },
    { id: "s2", winner: "mux", reads: [`${page}/`] },
    { id: "s3", winner: "imgix", reads: [`${page}?ref=1`] },
    { id: "s4", winner: "cloudinary", reads: [page] },
  ]);
  const [c] = generateFixCandidates(input).candidates.filter((c) => c.type === "own_page_loses");
  assert.equal(c.id, "own_page_loses:cloudinary.com/products/video");
  assert.equal(c.surface_tag, "yours");
  assert.deepEqual([c.evidence.n_sessions, c.evidence.n_failed], [4, 3]);
  assert.deepEqual(c.evidence.winners, [
    { name: "Mux", count: 2 },
    { name: "imgix", count: 1 },
  ]);
  assert.deepEqual(c.evidence.session_ids, ["s1", "s2", "s3"]);
  assert.match(c.action, /Mux and imgix/);
  assert.match(c.why, /won 1 and lost 3/);
});

test("a brand page that wins as often as it loses is left alone", () => {
  const page = "https://cloudinary.com/pricing";
  const input = study([
    { id: "s1", winner: "mux", reads: [page] },
    { id: "s2", winner: "mux", reads: [page] },
    { id: "s3", winner: "mux", reads: [page] },
    { id: "s4", winner: "cloudinary", reads: [page] },
    { id: "s5", winner: "cloudinary", reads: [page] },
    { id: "s6", winner: "cloudinary", reads: [page] },
  ]);
  assert.ok(!ids(input).some((id) => id.startsWith("own_page_loses")));
});

test("a rival page only counts where no brand page was read", () => {
  const rival = "https://mux.com/docs/guides/video";
  const rows = [
    { id: "s1", winner: "mux", reads: [rival] },
    { id: "s2", winner: "mux", reads: [rival] },
    { id: "s3", winner: "mux", reads: [rival] },
    { id: "s4", winner: "mux", reads: [rival, "https://cloudinary.com/video"] },
  ];
  const [c] = generateFixCandidates(study(rows)).candidates.filter((c) => c.type === "rival_page_wins");
  assert.equal(c.id, "rival_page_wins:mux.com/docs/guides/video");
  assert.deepEqual([c.evidence.n_sessions, c.evidence.n_failed], [4, 3]);
  assert.match(c.evidence.urls[0].note, /Mux won 4, 3 of them without a Cloudinary page being read/);

  // Two of four is not enough once one of the reads did reach a brand page.
  const weaker = study([...rows.slice(0, 2), rows[3], { id: "s5", winner: "cloudinary", reads: [rival] }]);
  assert.ok(!ids(weaker).some((id) => id.startsWith("rival_page_wins")));
});

test("third-party sites become candidates with their tag; standard sites never do", () => {
  const rows = ["s1", "s2", "s3"].map((id) => ({
    id,
    winner: "mux",
    reads: [`https://www.g2.com/categories/video-${id}`, "https://developer.mozilla.org/en-US/docs/Web/Media"],
  }));
  const candidates = generateFixCandidates(study(rows)).candidates.filter((c) => c.type === "third_party_gap");
  assert.deepEqual(
    candidates.map((c) => [c.id, c.surface_tag]),
    [["third_party_gap:g2.com", "your-listing"]]
  );
  assert.match(candidates[0].action, /Claim or complete Cloudinary's listing on g2\.com/);
  assert.equal(candidates[0].evidence.urls.length, 3);

  // A site where agents do name the brand isn't a gap.
  const named = rows.map((r) => ({ ...r, named: [{ id: "cloudinary", framing: "alternative" }] }));
  assert.ok(!ids(study(named)).some((id) => id.startsWith("third_party_gap")));
});

test("a vertical where the brand is never read or named is a candidate, with the searches", () => {
  const rows = ["s1", "s2", "s3", "s4"].map((id, i) => ({
    id,
    vertical: "images",
    winner: "imgix",
    searches: i < 3 ? ["image cdn for next.js"] : ["best image api"],
  }));
  const [c] = generateFixCandidates(study(rows)).candidates.filter((c) => c.type === "missing_from_vertical");
  assert.equal(c.id, "missing_from_vertical:images");
  assert.equal(c.vertical, "images");
  assert.match(c.title, /Image API/);
  assert.deepEqual(c.evidence.searches?.[0], { query: "image cdn for next.js", count: 3 });
  assert.match(c.action, /"image cdn for next\.js"/);
});

test("a vertical where the brand is named but not picked carries the agents' reasons", () => {
  const rows = ["s1", "s2", "s3"].map((id, i) => ({
    id,
    winner: "mux",
    named: [{ id: "cloudinary", framing: i === 0 ? "negative" : "alternative", reason: i === 0 ? "Pricing is unclear" : "More general-purpose" }],
  }));
  const [c] = generateFixCandidates(study(rows)).candidates.filter((c) => c.type === "named_not_picked");
  assert.equal(c.id, "named_not_picked:video");
  assert.match(c.why, /3 of 3 Video API sessions, 1 of them as a warning/);
  assert.deepEqual(c.evidence.reasons, ["Pricing is unclear", "More general-purpose"]);
});

test("setup failures after a brand pick are a candidate when the runner measured them", () => {
  const rows = ["s1", "s2", "s3", "s4"].map((id, i) => ({
    id,
    winner: "cloudinary",
    outcome: i < 3 ? { installed: true, configured_correctly: false, configured_correctly_evidence: "Upload preset missing" } : { installed: true },
  }));
  const [c] = generateFixCandidates(study(rows)).candidates.filter((c) => c.type === "setup_failed");
  assert.deepEqual([c.evidence.n_sessions, c.evidence.n_failed], [4, 3]);
  assert.deepEqual(c.evidence.reasons, ["Upload preset missing"]);
  // Without recorded outcomes there's nothing to say.
  const unmeasured = rows.map(({ outcome: _outcome, ...r }) => r);
  assert.ok(!ids(study(unmeasured)).includes("setup_failed:all"));
});

test("synthetic demo sessions are ignored", () => {
  const page = "https://cloudinary.com/products/video";
  const rows = ["s1", "s2", "s3"].map((id) => ({ id, winner: "mux", reads: [page], runner: "synthetic-demo" }));
  const result = generateFixCandidates(study(rows));
  assert.equal(result.n_sessions, 0);
  assert.deepEqual(result.candidates, []);
});

test("candidates are ranked by impact and confidence and linked to the fix that covers them", () => {
  const video = "https://cloudinary.com/products/video";
  const pricing = "https://cloudinary.com/pricing";
  const rows = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: `v${i}`, winner: "mux", reads: [video] })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, winner: "imgix", reads: [pricing] })),
  ];
  const fixes = [{ rank: 2, title: "Give the video product pages something to win on", urls: ["https://www.cloudinary.com/products/video/"] }];
  const pages = generateFixCandidates(study(rows, { fixes })).candidates.filter((c) => c.type === "own_page_loses");
  assert.deepEqual(
    pages.map((c) => [c.id, c.covered_by_fix?.rank ?? null]),
    [
      ["own_page_loses:cloudinary.com/products/video", 2],
      ["own_page_loses:cloudinary.com/pricing", null],
    ]
  );
  // Same input, same IDs: a re-run doesn't renumber candidates.
  assert.deepEqual(ids(study(rows, { fixes })), ids(study(rows, { fixes })));
});

test("a promoted candidate has the fix-list shape and remembers where it came from", () => {
  const page = "https://cloudinary.com/products/video";
  const input = study(["s1", "s2", "s3"].map((id) => ({ id, winner: "mux", reads: [page] })));
  const [c] = generateFixCandidates(input).candidates;
  const fix = candidateToFix(c, 9);
  assert.deepEqual(Object.keys(fix), ["rank", "title", "surface_tag", "action", "why", "model_urls", "uplift_estimate", "generated_from"]);
  assert.equal(fix.rank, 9);
  assert.equal(fix.generated_from, c.id);
  assert.deepEqual(fix.model_urls, c.evidence.urls);
});
