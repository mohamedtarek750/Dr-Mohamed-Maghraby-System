/** Full years between a birth date (YYYY-MM-DD) and today (or `on`). Null when the date is missing or not valid. */
export function ageFrom(birthDate: string | null | undefined, on: Date = new Date()): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [y, m, d] = birthDate.split("-").map(Number);
  let age = on.getFullYear() - y;
  if (on.getMonth() + 1 < m || (on.getMonth() + 1 === m && on.getDate() < d)) age--;
  return age >= 0 && age <= 130 ? age : null;
}
/** The age to show: worked out from the birth date when there is one, else the age typed in. */
export const shownAge = (p: { birthDate?: string | null; age?: number | null }) => ageFrom(p.birthDate) ?? p.age ?? null;
