"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const KEY = "theme";
/** Runs before the first paint inside the system (staff and patient accounts) so a dark page never flashes white. */
export const THEME_INIT = `try{if(localStorage.getItem("${KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

/** Dark mode belongs to the system only: turned on while a system page is open, off again on the public site. */
export function ThemeScope() {
  useEffect(() => {
    try { document.documentElement.classList.toggle("dark", localStorage.getItem(KEY) === "dark"); } catch {}
    return () => document.documentElement.classList.remove("dark");
  }, []);
  return null;
}

export function ThemeToggle({ dark: darkLabel, light: lightLabel }: { dark: string; light: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const flip = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem(KEY, next ? "dark" : "light"); } catch {}
  };
  return (
    <button type="button" onClick={flip} className="btn btn-ghost btn-sm px-2" aria-label={dark ? lightLabel : darkLabel} title={dark ? lightLabel : darkLabel}>
      {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </button>
  );
}
