import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../providers/email";
import { env } from "../lib/env";
import { fmtDate } from "../lib/time";

const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`; };

/** Morning email to the doctor (owner accounts): today's periods, how many are booked, first visits vs follow-ups. */
export async function sendMorningDigest(date: string) {
  const owners = await db.select({ email: schema.users.email }).from(schema.users)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true), eq(schema.roles.isOwner, true)));
  if (!owners.length) return 0;
  const rows = (await db.execute(sql`
    select s.id, s.start_time, s.end_time, br.name_ar, br.is_online,
      count(b.id) filter (where b.visit_type = 'regular')::int as regular,
      count(b.id) filter (where b.visit_type = 'urgent')::int as urgent,
      count(b.id) filter (where b.is_follow_up)::int as follow_ups,
      count(b.id) filter (where not b.is_follow_up)::int as first_visits
    from sessions s join branches br on br.id = s.branch_id
    left join bookings b on b.session_id = s.id and b.status = 'confirmed'
    where s.date = ${date} and s.status = 'open'
    group by s.id, s.start_time, s.end_time, br.name_ar, br.is_online, br.name_ar
    order by br.name_ar, s.start_time`)) as unknown as { start_time: string; end_time: string; name_ar: string; is_online: boolean; regular: number; urgent: number; follow_ups: number; first_visits: number }[];
  const total = rows.reduce((n, r) => n + Number(r.regular) + Number(r.urgent), 0);
  const lines = rows.length
    ? rows.map((r) => `• ${r.name_ar}${r.is_online ? "" : ` (${t12(r.start_time)} – ${t12(r.end_time)})`}: ${Number(r.regular) + Number(r.urgent)} مريض — ${r.first_visits} كشف أول و${r.follow_ups} متابعة${Number(r.urgent) ? `، منهم ${r.urgent} مستعجل` : ""}`)
    : ["لا توجد فترات عمل اليوم."];
  const text = `صباح الخير يا دكتور،\n\nملخص يوم ${fmtDate(date, "ar")}:\nإجمالي المرضى المؤكدين: ${total}\n\n${lines.join("\n")}\n\nالتفاصيل: ${env.appUrl()}/dashboard`;
  for (const o of owners) await sendEmail({ to: o.email, subject: `ملخص اليوم: ${total} مريض`, text });
  return owners.length;
}
