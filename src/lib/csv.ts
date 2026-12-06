export const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // prevent spreadsheet formula injection; plain numbers (also negative refunds) stay numbers
  const safe = /^-?\d+(\.\d+)?$/.test(s) ? s : /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
