import { CLINIVLY_URL, CLINIVLY_NAME } from "@/lib/brand";

/** "Created by Clinivly": one line at the very bottom of the website and the system. */
export function MadeBy({ className = "" }: { className?: string }) {
  return (
    <p className={`py-3 text-center text-[11px] text-muted ${className}`} dir="ltr">
      Created by <a href={CLINIVLY_URL} target="_blank" rel="noopener" className="font-semibold hover:text-crimson">{CLINIVLY_NAME}</a>
    </p>
  );
}
