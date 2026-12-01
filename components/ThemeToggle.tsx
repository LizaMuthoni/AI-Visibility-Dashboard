"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

/** Simple light/dark toggle. Reads/writes localStorage + toggles the `dark` class on <html>. */
export default function ThemeToggle({ square = false }: { square?: boolean }) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle theme"
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={`flex h-9 w-9 shrink-0 items-center justify-center border bg-bg text-ink transition-colors hover:bg-border/40 ${
        square ? "rounded-none border-2 border-border" : "rounded-md border-border"
      }`}
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
