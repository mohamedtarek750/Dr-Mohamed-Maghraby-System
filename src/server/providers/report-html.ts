import { shell } from "./email-html";

/**
 * Building blocks for the doctor's report e-mails (daily, weekly, monthly): big numbers with the change since the
 * period before, small tables and lists. Tables and inline styles only, so Gmail and Outlook draw them the same way.
 * Everything is right-to-left Arabic. A change is always written in words beside its arrow, never shown by colour alone.
 */
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CRIMSON = "#a32035", INK = "#1d1b1a", MUTED = "#6b6461", PAPER = "#faf6f3", LINE = "#ece5e0";
const GOOD = "#1c6b45", GOOD_BG = "#e6f3ec", BAD = "#9a1c2e", BAD_BG = "#fbe9ec";
const FONT = "'Segoe UI',Tahoma,Arial,sans-serif";

/** A change since the period before. `good` says whether this direction is welcome (more absences is not). */
export type Change = { dir: "up" | "down" | "same"; text: string; good: boolean } | null;
export type Tile = { label: string; value: string; unit?: string; change?: Change; note?: string };

function chip(c: Change) {
  if (!c) return "";
  const [fg, bg] = c.dir === "same" ? [MUTED, PAPER] : c.good ? [GOOD, GOOD_BG] : [BAD, BAD_BG];
  const arrow = c.dir === "up" ? "▲" : c.dir === "down" ? "▼" : "●";
  return `<div style="margin-top:8px"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${bg};color:${fg};font:700 12px/1.5 ${FONT}">${arrow}&nbsp;${esc(c.text)}</span></div>`;
}
function tile(t: Tile) {
  return `<td width="50%" valign="top" style="padding:6px"><div style="background:${PAPER};border:1px solid ${LINE};border-radius:14px;padding:14px 16px">
<div style="font:13px/1.5 ${FONT};color:${MUTED}">${esc(t.label)}</div>
<div style="font:700 26px/1.3 ${FONT};color:${INK};margin-top:2px" dir="rtl">${esc(t.value)}${t.unit ? `<span style="font:600 13px ${FONT};color:${MUTED}">&nbsp;${esc(t.unit)}</span>` : ""}</div>
${chip(t.change ?? null)}${t.note ? `<div style="font:12px/1.6 ${FONT};color:${MUTED};margin-top:6px">${esc(t.note)}</div>` : ""}</div></td>`;
}

export const R = {
  /** The line under the clinic header: what this report is and the days it covers. */
  title: (text: string, sub?: string) => `<h2 style="margin:0;color:${INK};font:700 21px/1.5 ${FONT}">${esc(text)}</h2>${sub ? `<div style="font:14px/1.7 ${FONT};color:${MUTED};margin-top:2px">${esc(sub)}</div>` : ""}`,
  section: (text: string) => `<div style="margin:22px 0 6px;padding-bottom:6px;border-bottom:2px solid ${CRIMSON};font:700 16px/1.5 ${FONT};color:${INK}">${esc(text)}</div>`,
  /** Big numbers, two to a row. */
  tiles: (items: Tile[]) => {
    let rows = "";
    for (let i = 0; i < items.length; i += 2) rows += `<tr>${tile(items[i])}${items[i + 1] ? tile(items[i + 1]) : `<td width="50%"></td>`}</tr>`;
    return `<table role="presentation" width="100%" dir="rtl" style="border-collapse:collapse;margin:8px -6px 0;width:calc(100% + 12px)">${rows}</table>`;
  },
  /** A small table; the first column is the name, the rest are short values. */
  table: (head: string[], rows: string[][]) => {
    if (!rows.length) return "";
    const th = head.map((h, i) => `<th style="padding:8px 10px;font:700 12px ${FONT};color:${MUTED};text-align:${i ? "center" : "right"};border-bottom:1px solid ${LINE}">${esc(h)}</th>`).join("");
    const tr = rows.map((r) => `<tr>${r.map((c, i) => `<td style="padding:9px 10px;font:${i ? "14px" : "600 14px"}/1.6 ${FONT};color:${INK};text-align:${i ? "center" : "right"};border-bottom:1px solid ${LINE}" dir="auto">${esc(c)}</td>`).join("")}</tr>`).join("");
    return `<table role="presentation" width="100%" dir="rtl" style="border-collapse:collapse;margin:6px 0 4px">${head.length ? `<tr>${th}</tr>` : ""}${tr}</table>`;
  },
  /** Label and value pairs in a soft card. */
  pairs: (rows: [string, string][]) => rows.length ? `<table role="presentation" width="100%" dir="rtl" style="border-collapse:collapse;background:${PAPER};border-radius:12px;margin:8px 0">${rows.map(([k, v]) => `<tr><td style="padding:9px 14px;color:${MUTED};font:14px ${FONT};text-align:right;white-space:nowrap">${esc(k)}</td><td style="padding:9px 14px;color:${INK};font:700 15px ${FONT};text-align:left" dir="auto">${esc(v)}</td></tr>`).join("")}</table>` : "",
  list: (items: string[]) => items.length ? `<ul style="margin:6px 0;padding:0 18px 0 0;color:${INK};font:14px/1.9 ${FONT}">${items.map((x) => `<li dir="auto">${esc(x)}</li>`).join("")}</ul>` : "",
  text: (t: string) => `<p style="margin:8px 0;color:${INK};font:15px/1.8 ${FONT}" dir="auto">${esc(t)}</p>`,
  note: (t: string) => `<p style="margin:8px 0;color:${MUTED};font:13px/1.8 ${FONT}" dir="auto">${esc(t)}</p>`,
  /** A card for one period: its place and time on top, its patients under it. */
  card: (head: string, sub: string, inner: string) => `<div style="border:1px solid ${LINE};border-radius:14px;margin:12px 0;overflow:hidden"><div style="background:${PAPER};padding:11px 14px;border-bottom:1px solid ${LINE}"><div style="font:700 15px/1.5 ${FONT};color:${INK}">${esc(head)}</div><div style="font:13px/1.5 ${FONT};color:${MUTED}">${esc(sub)}</div></div><div style="padding:4px 8px 8px">${inner}</div></div>`,
  button: (label: string, url: string) => `<div style="margin:20px 0 4px;text-align:center"><a href="${esc(url)}" style="display:inline-block;background:${CRIMSON};color:#fff;text-decoration:none;font:700 14px ${FONT};padding:12px 24px;border-radius:12px">${esc(label)}</a></div>`,
};

/** A whole report e-mail: the blocks inside the clinic's frame. */
export function reportHtml(subject: string, blocks: (string | false | null | undefined)[]) {
  return shell(subject, `<div dir="rtl" style="text-align:right">${blocks.filter(Boolean).join("")}</div>`);
}
