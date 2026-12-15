/** Shown instantly while the next dashboard page loads, so a menu tap always responds. */
export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-line" />
      <div className="card h-28 animate-pulse bg-paper" />
      <div className="card h-28 animate-pulse bg-paper" />
      <div className="card h-28 animate-pulse bg-paper" />
    </div>
  );
}
