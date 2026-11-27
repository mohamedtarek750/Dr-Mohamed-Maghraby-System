import type { Identity } from "@/server/services/settings";
import { cn } from "@/lib/l";

const ICONS: Record<string, string> = {
  facebook: "M14 9h3V5h-3c-2.8 0-4 1.7-4 4v2H7v4h3v8h4v-8h3l1-4h-4V9.5c0-.4.2-.5.5-.5z",
  instagram: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.5 5.3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM7.5 2h9A5.5 5.5 0 0 1 22 7.5v9a5.5 5.5 0 0 1-5.5 5.5h-9A5.5 5.5 0 0 1 2 16.5v-9A5.5 5.5 0 0 1 7.5 2zm0 1.8a3.7 3.7 0 0 0-3.7 3.7v9a3.7 3.7 0 0 0 3.7 3.7h9a3.7 3.7 0 0 0 3.7-3.7v-9a3.7 3.7 0 0 0-3.7-3.7z",
  youtube: "M22 8.2a3 3 0 0 0-2.1-2.1C18 5.6 12 5.6 12 5.6s-6 0-7.9.5A3 3 0 0 0 2 8.2 31 31 0 0 0 1.6 12 31 31 0 0 0 2 15.8a3 3 0 0 0 2.1 2.1c1.9.5 7.9.5 7.9.5s6 0 7.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .4-3.8 31 31 0 0 0-.4-3.8zM10 15V9l5.2 3z",
  tiktok: "M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.8 5.8 0 1 0 5 5.7V9.1a7.4 7.4 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.3-1.6z",
};

export function socialList(id: Identity) {
  return [
    ["facebook", "Facebook", id.facebook], ["facebook", "Facebook", id.facebook2], ["instagram", "Instagram", id.instagram],
    ["youtube", "YouTube", id.youtube], ["tiktok", "TikTok", id.tiktok],
  ].filter(([, , u]) => !!u) as [string, string, string][];
}

export function SocialLinks({ identity, size = "md", className }: { identity: Identity; size?: "sm" | "md"; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-2", className)}>
      {socialList(identity).map(([k, label, url], i) => (
        <li key={url + i}>
          <a href={url} target="_blank" rel="noopener me" aria-label={label} title={label}
            className={cn("grid place-items-center rounded-full border border-line bg-white text-ink-soft transition hover:border-crimson hover:text-crimson", size === "sm" ? "h-9 w-9" : "h-11 w-11")}>
            <svg viewBox="0 0 24 24" className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} fill="currentColor" aria-hidden><path d={ICONS[k]} fillRule="evenodd" /></svg>
          </a>
        </li>
      ))}
    </ul>
  );
}
