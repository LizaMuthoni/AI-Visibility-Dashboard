import assert from "node:assert/strict";
import test from "node:test";
import { digestEmail, eventEmail, eventSlackText, fixLink, notifyRecipients, parseNotifyEmails, type FixEvent } from "./fixNotifications";

const event: FixEvent = {
  category: "appsflyer",
  fixTitle: "Publish the SDK quick start",
  kind: "draft_returned",
  eventKey: "draft:41",
  summary: "Draft version 2 from the AgentSq optimization agent.",
};

test("typed addresses are split, cleaned and checked", () => {
  assert.deepEqual(parseNotifyEmails(" Jane@Acme.com, bob@acme.com;jane@acme.com "), { emails: ["jane@acme.com", "bob@acme.com"], error: null });
  assert.match(parseNotifyEmails("jane@acme.com, nope").error!, /"nope"/);
  assert.deepEqual(parseNotifyEmails(""), { emails: [], error: null });
  assert.match(parseNotifyEmails(Array.from({ length: 11 }, (_, i) => `a${i}@x.co`).join(",")).error!, /at most 10/);
});

test("recipients are the chosen addresses, else the people invited", () => {
  assert.deepEqual(notifyRecipients({ mode: "immediate", emails: [], slack: true }, ["Jane@acme.com", "bad"]), ["jane@acme.com"]);
  assert.deepEqual(notifyRecipients({ mode: "immediate", emails: ["ops@acme.com"], slack: true }, ["jane@acme.com"]), ["ops@acme.com"]);
});

test("the link opens the fix on its Track tab", () => {
  assert.equal(fixLink("https://app.agentsq.co/", "appsflyer", "Publish the SDK quick start"), "https://app.agentsq.co/fixes?category=appsflyer&fix=Publish+the+SDK+quick+start&tab=track");
});

test("an event email names the fix, what happened and links to it, escaped", () => {
  const email = eventEmail({ ...event, fixTitle: "Fix <b>this</b>" }, "https://app.agentsq.co", "AppsFlyer");
  assert.equal(email.subject, 'AgentSq: "Fix <b>this</b>" has a draft ready for you');
  assert.match(email.html, /Fix &lt;b&gt;this&lt;\/b&gt;/);
  assert.match(email.html, /Draft version 2/);
  assert.match(email.html, /fixes\?category=appsflyer&amp;fix=Fix\+%3Cb%3Ethis%3C%2Fb%3E&amp;tab=track/);
  assert.match(email.html, /daily digest/);
});

test("a digest groups the day's events by kind", () => {
  const email = digestEmail(
    [event, { ...event, kind: "approval_needed", eventKey: "action:1", summary: "A GitHub issue needs your approval." }, { ...event, eventKey: "draft:42" }],
    "https://app.agentsq.co",
    "AppsFlyer"
  );
  assert.equal(email.subject, "AgentSq: 3 fix updates for AppsFlyer");
  assert.match(email.html, /Waiting for your approval \(1\)/);
  assert.match(email.html, /Drafts ready \(2\)/);
  assert.ok(!/Retest results/.test(email.html));
});

test("the Slack line carries the link", () => {
  assert.match(eventSlackText(event, "https://app.agentsq.co"), /has a draft ready for you\. Draft version 2.*https:\/\/app\.agentsq\.co\/fixes\?/);
});
