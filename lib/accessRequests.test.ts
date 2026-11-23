import assert from "node:assert/strict";
import test from "node:test";
import { allowedActions, inviteEmail, passwordProblem, setPasswordUrl, usernameFor, MIN_PASSWORD_LENGTH } from "./accessRequests";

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
  assert.deepEqual(allowedActions("new"), ["invite", "decline"]);
  assert.deepEqual(allowedActions("approved"), ["invite", "decline"]);
  assert.deepEqual(allowedActions("invited"), ["resend"]);
  // A declined request can still be invited if the team changes its mind.
  assert.deepEqual(allowedActions("declined"), ["invite"]);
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
