// Per-client look for the welcome banner: brand colour(s) and the logo saved in
// public/clients/<slug>.png. Colours are picked from each brand's public logo;
// a category with no entry gets a stable colour derived from its slug.

export interface BrandTheme {
  color: string;
  /** Optional second colour for a gradient accent. */
  color2?: string;
  /** Text colour that stays readable on `color`. */
  onColor: string;
  /** Logo path, or null when there is no saved logo (a letter badge is shown instead). */
  logo: string | null;
}

const KNOWN: Record<string, { color: string; color2?: string }> = {
  canva: { color: "#7D2AE8", color2: "#00C4CC" },
  cloudinary: { color: "#3448C5" },
  aws: { color: "#FF9900" },
  asana: { color: "#F06A6A" },
  docker: { color: "#2496ED" },
  uploadcare: { color: "#FFC93C" },
  clay: { color: "#52BDEB" },
  groundcover: { color: "#16264A" },
  transloadit: { color: "#16264A" },
  appsflyer: { color: "#1F2937" },
  anchor: { color: "#5030E0" },
  cognee: { color: "#BC9BFF" },
};

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#111827" : "#FFFFFF";
}

export function getBrandTheme(slug: string): BrandTheme {
  const known = KNOWN[slug];
  if (known) return { ...known, onColor: readableOn(known.color), logo: `/clients/${slug}.png` };
  let hash = 0;
  for (const ch of slug) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const color = hslToHex(hash % 360, 0.55, 0.45);
  return { color, onColor: readableOn(color), logo: null };
}
