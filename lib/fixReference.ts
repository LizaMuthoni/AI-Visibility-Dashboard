export function makeFixReference(category: string, fixTitle: string | null | undefined): string | null {
  if (!fixTitle?.trim()) return null;
  return `${category}:${fixTitle.trim().toLowerCase()}`;
}
