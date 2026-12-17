import assert from "node:assert/strict";
import test from "node:test";
import {
  accessRequestsInboxUrl,
  acceptedEmail,
  allowedActions,
  cleanTeamNote,
  daysWaiting,
  defaultFilter,
  domainFromWebsite,
  filterCounts,
  inviteEmail,
  isAccepted,
  matchesFilter,
  newClientSlug,
  passwordProblem,
  setPasswordUrl,
  usernameFor,
  wantsSampleReport,
  MAX_TEAM_NOTE_LENGTH,
  MIN_PASSWORD_LENGTH,
  SAMPLE_REPORT_MARK,
  type AccessRequestStatus,
} from "./accessRequests";

test("a new password must be long enough and typed the same twice", () => {
  assert.equal(passwordProblem("short", "short"), `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  assert.equal(passwordProblem("long enough", "long enougj"), "The two passwords don't match.");
  assert.equal(passwordProblem("x".repeat(201), "x".repeat(201)), "Use at most 200 characters.");
  assert.equal(passwordProblem("long enough", "long enough"), null);
});

test("the set-password link carries the token and tolerates a trailing slash", () => {
  assert.equal(setPasswordUrl("https://app.agentsq.co/", "abc+/="), "https://app.agentsq.co/set-password?token_hash=abc%2B%2F%3D");
  assert.equal(setPasswordUrl("http://localhost:3100", "t1"), "http://localhost:3100/set-password?token_hash=t1");
});

test("the username is the category slug the sign-in page understands", () => {
  assert.equal(usernameFor("cloudinary"), "cloudinary");
});

test("what an admin can do depends on where the request stands", () => {
  assert.deepEqual(allowedActions("new"), ["accept", "decline"]);
  // Back in the inbox after its login was deleted: accept again.
  assert.deepEqual(allowedActions("approved"), ["accept", "decline"]);
  // Accepted, working on it: the next step is sending access.
  assert.deepEqual(allowedActions("approved", "acme"), ["invite", "decline"]);
  assert.deepEqual(allowedActions("invited", "acme"), ["resend"]);
  // A declined request can still be accepted if the team changes its mind.
  assert.deepEqual(allowedActions("declined"), ["accept"]);
  assert.equal(isAccepted({ status: "approved", category: "acme" }), true);
  assert.equal(isAccepted({ status: "approved", category: null }), false);
});

test("the accepted email says we're working on it, with no login or link, escaping the form's text", () => {
  const sample = acceptedEmail({ fullName: " <i>Ada</i> Lovelace", company: "A&B", sampleReport: true });
  assert.equal(sample.subject, "We're working on your AgentSq request");
  assert.match(sample.html, /Hi &lt;i&gt;Ada&lt;\/i&gt;,/);
  assert.match(sample.html, /for A&amp;B/);
  assert.match(sample.html, /sample report/);
  assert.ok(!/set-password|Username|Password/.test(sample.html));
  assert.ok(!/sample report/.test(acceptedEmail({ fullName: "", company: "", sampleReport: false }).html));
});

test("the invite email gives the username and link, escaping what the form sent", () => {
  const email = inviteEmail({
    fullName: "  <b>Grace</b> Hopper ",
    username: "cloudinary",
    link: "https://app.agentsq.co/set-password?token_hash=a&b",
    signInUrl: "https://app.agentsq.co/signin",
  });
  assert.equal(email.subject, "Your AgentSq access");
  assert.match(email.html, /Hi &lt;b&gt;Grace&lt;\/b&gt;,/);
  assert.ok(!email.html.includes("<b>Grace</b>"));
  assert.match(email.html, /Username: <strong>cloudinary<\/strong>/);
  assert.match(email.html, /href="https:\/\/app\.agentsq\.co\/set-password\?token_hash=a&amp;b"/);
  assert.match(email.html, /expires in 1 hour\./);
  assert.match(inviteEmail({ fullName: "", username: "x", link: "l", signInUrl: "s" }).html, /Hi there,/);
});

test("the inbox filters: New covers new and approved, and counts add up", () => {
  const rows = (["new", "approved", "invited", "declined", "invited"] as AccessRequestStatus[]).map((status) => ({ status }));
  assert.deepEqual(filterCounts(rows), { new: 2, invited: 2, declined: 1, all: 5 });
  assert.equal(matchesFilter("approved", "new"), true);
  assert.equal(matchesFilter("invited", "new"), false);
  assert.equal(matchesFilter("declined", "all"), true);
});

test("the inbox opens on New when something is waiting, otherwise on All", () => {
  assert.equal(defaultFilter([{ status: "invited" }, { status: "new" }]), "new");
  assert.equal(defaultFilter([{ status: "invited" }, { status: "declined" }]), "all");
  assert.equal(defaultFilter([]), "all");
});

test("a sample report request is recognised from the note the forms send", () => {
  assert.equal(wantsSampleReport(`${SAMPLE_REPORT_MARK}\n\nWe sell a video API.`), true);
  assert.equal(wantsSampleReport(`  ${SAMPLE_REPORT_MARK}`), true);
  assert.equal(wantsSampleReport("Please send a sample report requested by our CTO"), false);
  assert.equal(wantsSampleReport(null), false);
});

test("days waiting are whole days, never negative", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  assert.equal(daysWaiting("2026-12-07T09:00:00Z", now), 0);
  assert.equal(daysWaiting("2026-12-04T11:00:00Z", now), 3);
  assert.equal(daysWaiting("2026-12-08T09:00:00Z", now), 0);
  assert.equal(daysWaiting("not a date", now), 0);
});

test("the inbox link points at the requests on the Clients page", () => {
  assert.equal(accessRequestsInboxUrl("https://app.agentsq.co/"), "https://app.agentsq.co/admin/clients#access-requests");
});

test("a team note is trimmed, capped, and empty means none", () => {
  assert.equal(cleanTeamNote("  Robley replies  "), "Robley replies");
  assert.equal(cleanTeamNote("   "), null);
  assert.equal(cleanTeamNote(42), null);
  assert.equal(cleanTeamNote("x".repeat(MAX_TEAM_NOTE_LENGTH + 50))!.length, MAX_TEAM_NOTE_LENGTH);
});

test("the reset version of the email says it's a new password, same username", () => {
  const email = inviteEmail({ fullName: "Jane Doe", username: "acme", link: "https://app/x", signInUrl: "https://app/signin", reset: true });
  assert.equal(email.subject, "Set a new AgentSq password");
  assert.match(email.html, /set a new password/);
  assert.match(email.html, /Username: <strong>acme<\/strong>/);
});

test("a new client's slug comes from the company name and avoids taken ones", () => {
  assert.equal(newClientSlug("Acme, Inc.", []), "acme-inc");
  assert.equal(newClientSlug("Café Münch", []), "cafe-munch");
  assert.equal(newClientSlug("Acme", ["acme"]), "acme-2");
  assert.equal(newClientSlug("Acme", ["acme", "acme-2"]), "acme-3");
  assert.equal(newClientSlug("!!!", []), "");
});

test("a new client's domain comes from the website they typed", () => {
  assert.equal(domainFromWebsite("https://www.Acme.com/about"), "acme.com");
  assert.equal(domainFromWebsite("acme.io"), "acme.io");
  assert.equal(domainFromWebsite("not a site"), "");
  assert.equal(domainFromWebsite(null), "");
});
