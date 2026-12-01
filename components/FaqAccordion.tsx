"use client";

import { useState } from "react";
import { Plus, Minus } from "lucide-react";

interface Faq {
  q: string;
  a: string;
}

/** One open at a time, closed by default, in the website's boxed style. */
export default function FaqAccordion({ items }: { items: Faq[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <div className="site-box mx-auto mt-8 max-w-3xl divide-y-2 divide-border">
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
              <h3 className="text-base font-bold text-label">{f.q}</h3>
              {open ? <Minus size={18} className="shrink-0 text-ink" /> : <Plus size={18} className="shrink-0 text-ink" />}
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
