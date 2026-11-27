/** Inline bilingual helper: keeps Arabic and English text side by side so both stay equivalent. */
export const L = (locale: string, ar: string, en: string) => (locale === "en" ? en : ar);
export const pick = <T extends Record<string, unknown>>(locale: string, o: T, base: string): string =>
  String((o as Record<string, unknown>)[base + (locale === "en" ? "En" : "Ar")] ?? "");
export const lp = (locale: string, path: string) => (locale === "en" ? `/en${path === "/" ? "" : path}` : path);
export const money = (n: number, locale: string) => `${n.toLocaleString("en-US")} ${locale === "en" ? "EGP" : "جنيه"}`;
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
