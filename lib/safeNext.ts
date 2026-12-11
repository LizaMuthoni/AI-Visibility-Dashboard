/** Where to go after signing in. Only a path on this site is allowed, so a crafted
 *  /signin?next=https://elsewhere link cannot send a signed-in person off the app. */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Must start with a single "/" (not "//" or "/\"), and carry no control characters or backslashes.
  if (!/^\/(?![/\\])/.test(raw) || /[\u0000-\u001f\\]/.test(raw)) return null;
  // Never bounce back to the sign-in page itself.
  if (/^\/signin(?:[/?#]|$)/.test(raw)) return null;
  return raw;
}
