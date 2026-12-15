"use client";
import { usePathname } from "@/i18n/navigation";
import { CLINIVLY_URL, CLINIVLY_NAME } from "@/lib/brand";

/** Pages that belong to the system (booking, paying, signing in), where the credit is not shown. */
const SYSTEM = ["/book", "/pay", "/account"];

/** "Created by Clinivly": one line at the very bottom of the public website only (never inside the booking, patient or staff areas). */
export function MadeBy({ className = "" }: { className?: string }) {
  const path = usePathname();
  if (SYSTEM.some((p) => path === p || path.startsWith(p + "/"))) return null;
  return (
    <p className={`flex items-center justify-center gap-1.5 py-3 text-xs text-muted ${className}`} dir="ltr">
      <span>Created by</span>
      <a href={CLINIVLY_URL} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 font-bold text-ink underline decoration-crimson decoration-2 underline-offset-4 hover:text-crimson">
        {/* the Clinivly mark, on a clear background (its dark stroke turns light in dark mode) */}
        <svg viewBox="12 6 50 52" width={20} height={20} fill="none" strokeLinecap="round" aria-hidden className="h-5 w-5">
          <path d="M47.5 16.5 A22 22 0 1 0 47.5 47.5" stroke="var(--clinivly-mark, #0E2A47)" strokeWidth={7} />
          <path d="M18 32 H27 L31.5 22 L37 42 L41 32 H58" stroke="#14B8A6" strokeWidth={5} strokeLinejoin="round" />
        </svg>
        {CLINIVLY_NAME}
      </a>
    </p>
  );
}
