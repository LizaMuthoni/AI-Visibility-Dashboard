"use client";

import { useState } from "react";

function faviconUrl(domain: string) {
  return `https://icons.duckduckgo.com/ip3/${domain}.ico`;
}

/** Brand mark: the brand's favicon looked up from its domain, with a
 *  letter-tile fallback when there's no domain or the favicon fails to
 *  load - matches the GEO Radar design system's GR.mark() behavior. */
export default function BrandLogo({
  name,
  domain,
  size = 18,
  className = "",
}: {
  name: string;
  domain?: string | null;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const letter = (name.replace(/^[^A-Za-z0-9]+/, "")[0] || "?").toUpperCase();
  const showImg = !!domain && !failed;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-soft text-[10px] font-semibold text-label ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={faviconUrl(domain as string)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      ) : (
        letter
      )}
    </span>
  );
}
