"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

interface Faq {
  q: string;
  a: string;
}

/** Accordion-style FAQ list - one open at a time, closed by default so the
 *  section doesn't dump a wall of text on first scroll. */
export default function FaqAccordion({ items }: { items: Faq[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <div className="mx-auto mt-8 max-w-2xl divide-y divide-border rounded-xl border border-border bg-surface">
      {items.map((f, i) => {
        const open = openIndex === i;
        return (
          <div key={f.q}>
            <button
              type="button"
              onClick={() => setOpenIndex(open ? null : i)}
              aria-expanded={open}
              className="flex w-full items-center justify-between gap-4 p-5 text-left"
            >
              <h3 className="text-sm font-semibold text-label">{f.q}</h3>
              <ChevronDown
                size={16}
                className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
              />
            </button>
            {open && (
              <div className="px-5 pb-5">
                <p className="text-sm leading-relaxed text-muted">{f.a}</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
