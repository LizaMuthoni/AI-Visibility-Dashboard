// Pages fall back to this category when the URL has none, so the sidebar and
// command palette must fall back to the same one or they disagree with the page.
// AppsFlyer is the example we lead with (JA-10). Cloudinary has legacy data built on the old questions.
export const DEFAULT_CATEGORY = "appsflyer";

export function defaultCategorySlug(categories: { slug: string }[]): string {
  if (categories.length === 0 || categories.some((c) => c.slug === DEFAULT_CATEGORY)) return DEFAULT_CATEGORY;
  return categories[0].slug;
}
