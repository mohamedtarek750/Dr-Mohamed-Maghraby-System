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
      <a href={CLINIVLY_URL} target="_blank" rel="noopener" className="font-bold text-ink underline decoration-crimson decoration-2 underline-offset-4 hover:text-crimson">
        {CLINIVLY_NAME}
      </a>
    </p>
  );
}
