"use client";
import { useRef } from "react";

/** GET form that applies itself as soon as a date, select or checkbox changes (no "Show" button needed). */
export function AutoForm({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} className={className} onChange={(e) => {
      const t = e.target as unknown as HTMLInputElement;
      if (t.type === "date" || t.type === "checkbox" || t.tagName === "SELECT") { if (t.type === "date" && !t.value) return; ref.current?.requestSubmit(); }
    }}>
      {children}
    </form>
  );
}
