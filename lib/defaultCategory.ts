// Pages fall back to this category when the URL has none, so the sidebar and
// command palette must fall back to the same one or they disagree with the page.
export const DEFAULT_CATEGORY = "cloudinary";

export function defaultCategorySlug(categories: { slug: string }[]): string {
  if (categories.length === 0 || categories.some((c) => c.slug === DEFAULT_CATEGORY)) return DEFAULT_CATEGORY;
  return categories[0].slug;
}
