"use client";

import { useState } from "react";

/** Large client logo for the welcome banner, with a lettered fallback when there is no saved logo or it fails to load. */
export default function ClientLogo({ src, name, size = 64 }: { src: string | null; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex shrink-0 items-center justify-center rounded-2xl bg-bg text-xl font-bold text-ink ring-1 ring-border"
        aria-hidden
      >
        {name.slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className="shrink-0 rounded-2xl bg-white object-contain p-1 ring-1 ring-border"
    />
  );
}
