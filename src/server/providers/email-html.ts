import { env } from "../lib/env";

/**
 * Wraps any plain-text email in the clinic's branded HTML layout (inline styles only, so Gmail/Outlook render it).
 * The plain text stays as the fallback. Conventions used by the senders:
 *  - Arabic and English halves separated by a line "— — —"
 *  - "Label: value" lines become a details card
 *  - a line ending with a link becomes a button
 *  - "الرمز: 123456" / "Code: 123456" becomes a large code box
 */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CRIMSON = "#a32035", INK = "#1d1b1a", MUTED = "#6b6461", PAPER = "#faf6f3", LINE = "#ece5e0";

function section(text: string, rtl: boolean) {
  const dir = rtl ? "rtl" : "ltr", align = rtl ? "right" : "left";
  const font = rtl ? "'Segoe UI',Tahoma,Arial,sans-serif" : "-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
  const lines = text.split("\n");
  let html = "", rows: string[] = [], first = true;
  const flush = () => { if (rows.length) { html += `<table role="presentation" width="100%" style="border-collapse:collapse;background:${PAPER};border-radius:12px;margin:12px 0">${rows.join("")}</table>`; rows = []; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const code = line.match(/^(الرمز|Code)\s*:\s*(\d{4,8})$/);
    if (code) { flush(); html += `<div style="margin:16px 0;text-align:center"><div style="display:inline-block;padding:14px 28px;border-radius:12px;background:${PAPER};border:1px solid ${LINE};font:700 30px/1 Consolas,Menlo,monospace;letter-spacing:8px;color:${INK}" dir="ltr">${code[2]}</div></div>`; continue; }
    const link = line.match(/^(.*?)\s*:?\s*(https?:\/\/\S+)$/);
    if (link) {
      flush();
      const label = link[1].replace(/[:：]\s*$/, "").trim() || (rtl ? "فتح" : "Open");
      html += `<div style="margin:18px 0;text-align:center"><a href="${esc(link[2])}" style="display:inline-block;background:${CRIMSON};color:#fff;text-decoration:none;font:700 15px ${font};padding:13px 26px;border-radius:12px">${esc(label)}</a></div>`;
      continue;
    }
    const kv = line.match(/^([^:]{2,30}):\s*(.+)$/);
    if (kv && !line.startsWith("•")) {
      rows.push(`<tr><td style="padding:9px 14px;color:${MUTED};font:14px ${font};white-space:nowrap;vertical-align:top;text-align:${align}">${esc(kv[1])}</td><td style="padding:9px 14px;color:${INK};font:700 15px ${font};text-align:${align}" dir="auto">${esc(kv[2])}</td></tr>`);
      continue;
    }
    flush();
    if (first) { html += `<h2 style="margin:0 0 10px;color:${INK};font:700 20px/1.4 ${font}">${esc(line)}</h2>`; first = false; continue; }
    html += `<p style="margin:8px 0;color:${INK};font:15px/1.8 ${font}" dir="auto">${esc(line)}</p>`;
  }
  flush();
  return `<div dir="${dir}" style="text-align:${align}">${html}</div>`;
}

export function brandedHtml(subject: string, text: string) {
  const parts = text.split(/\n\s*—\s*—\s*—\s*\n/);
  const body = parts.map((p, i) => {
    const rtl = /[؀-ۿ]/.test(p.slice(0, 200)) && (parts.length === 1 || i === 0);
    return (i ? `<hr style="border:none;border-top:1px solid ${LINE};margin:24px 0">` : "") + section(p.trim(), rtl);
  }).join("");
  return shell(subject, body);
}

/** The clinic's e-mail frame around a ready-made body (the reports build their own body in report-html.ts). */
export function shell(subject: string, body: string) {
  const base = env.appUrl();
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${PAPER}">
<table role="presentation" width="100%" style="background:${PAPER};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:18px;border:1px solid ${LINE};overflow:hidden">
<tr><td style="background:${CRIMSON};height:6px"></td></tr>
<tr><td style="padding:22px 24px 6px" align="center">
  <img src="${base}/brand/avatar-v2.png" width="64" height="64" alt="" style="border-radius:50%;display:block;margin:0 auto 10px">
  <div style="font:700 18px Tahoma,Arial,sans-serif;color:${INK}">د. محمد مغربي</div>
  <div style="font:13px Tahoma,Arial,sans-serif;color:${MUTED};margin-top:2px">أمراض المخ والأعصاب والطب النفسي</div>
  <div style="font:12px Arial,sans-serif;color:${MUTED}">Dr. Mohamed Maghraby · Neurology &amp; Psychiatry</div>
</td></tr>
<tr><td style="padding:10px 24px 24px">${body}</td></tr>
<tr><td style="background:${PAPER};padding:16px 24px;border-top:1px solid ${LINE}" align="center">
  <div style="font:12px/1.7 Tahoma,Arial,sans-serif;color:${MUTED}">رسالة تلقائية — لا ترد عليها. للتواصل استخدم واتساب العيادة من الموقع.<br>Automated message — please do not reply.</div>
  <a href="${base}" style="font:700 12px Arial,sans-serif;color:${CRIMSON};text-decoration:none">${esc(base.replace(/^https?:\/\//, ""))}</a>
</td></tr>
</table></td></tr></table></body></html>`;
}
