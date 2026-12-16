import { and, eq, sql } from "drizzle-orm";
import { db, schema, sql as pg } from "./index";
import { PERMISSIONS, DEFAULT_ROLES } from "../lib/permissions";
import { DEFAULTS } from "../services/settings";
import { CONTENT_DEFAULTS } from "./content-defaults";
import { hashPassword } from "../lib/crypto";

export const ONLINE_START = "20:30";
export const ONLINE_END = "22:30";
/** The doctor works Saturday to Wednesday; online consultations are on Sunday and Tuesday evenings (editable). */
export const ONLINE_DAYS = [0, 2];

const BRANCHES = [
  {
    slug: "mohandessin",
    nameAr: "المهندسين – جامعة الدول العربية",
    nameEn: "Mohandessin — Gameat El Dowal",
    addressAr: "٢٢ شارع جامعة الدول العربية الرئيسي – الدور الثالث",
    addressEn: "22 Gameat El Dowal El Arabeya main street, 3rd floor",
    landmarksAr: "الجهة المقابلة لماكدونالدز وكوستا مباشرة",
    landmarksEn: "Directly opposite McDonald's and Costa",
    mapUrl: "https://maps.app.goo.gl/C5yDsebMU7fTZDhm9",
    isOnline: false, sort: 1,
    days: [6, 0, 1, 2], periods: [["13:00", "15:00"], ["18:00", "20:00"]],
    prices: { regular: 2000, urgent: 3000 }, urgentOffered: true, cap: [13, 2],
  },
  {
    slug: "fifth-settlement",
    nameAr: "التجمع الخامس – CMC",
    nameEn: "Fifth Settlement — CMC",
    addressAr: "الدور الأرضي – عيادة رقم ١",
    addressEn: "Ground floor, clinic no. 1",
    landmarksAr: "داخل مركز CMC الطبي", landmarksEn: "Inside the CMC medical centre",
    mapUrl: "https://maps.app.goo.gl/zC3WKCgA9p9qcY219",
    isOnline: false, sort: 2,
    days: [3], periods: [["12:00", "14:00"], ["18:00", "20:00"]],
    prices: { regular: 2500, urgent: 4000 }, urgentOffered: true, cap: [13, 2],
  },
  {
    slug: "online",
    nameAr: "استشارة أونلاين (زووم)",
    nameEn: "Online consultation (Zoom)",
    addressAr: "متاحة داخل مصر وخارجها", addressEn: "Available inside and outside Egypt",
    landmarksAr: "", landmarksEn: "", mapUrl: null,
    isOnline: true, sort: 3,
    // online: one evening period on Sunday and Tuesday; booking staff set the exact time afterwards
    days: ONLINE_DAYS, periods: [[ONLINE_START, ONLINE_END]],
    prices: { regular: 3000, urgent: 4500 }, urgentOffered: true, cap: [13, 2],
  },
];

// Paymob methods in Egypt. integrationEnv = env var holding the Paymob integration ID.
const METHODS: [string, string, string, string, string, boolean, boolean, string | null][] = [
  // key, ar, en, channel, group, enabled, instant, env
  ["paymob_card", "بطاقة بنكية (فيزا، ماستركارد، ميزة)", "Card (Visa, Mastercard, Meeza)", "gateway", "card", true, true, "PAYMOB_INTEGRATION_CARD"],
  ["paymob_wallet", "محفظة موبايل (فودافون كاش، أورنج كاش، اتصالات كاش e&، وي باي)", "Mobile wallet (Vodafone Cash, Orange Cash, e& money, WE Pay)", "gateway", "wallet", true, true, "PAYMOB_INTEGRATION_WALLET"],
  ["paymob_apple_pay", "Apple Pay", "Apple Pay", "gateway", "card", true, true, "PAYMOB_INTEGRATION_APPLE_PAY"],
  ["paymob_google_pay", "Google Pay", "Google Pay", "gateway", "card", true, true, "PAYMOB_INTEGRATION_GOOGLE_PAY"],
  ["paymob_valu", "ڤاليو", "valU", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_VALU"],
  ["paymob_sympl", "سيمبل", "Sympl", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_SYMPL"],
  ["paymob_souhoola", "سهولة", "Souhoola", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_SOUHOOLA"],
  ["paymob_halan", "حالًا", "Halan", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_HALAN"],
  ["paymob_aman", "أمان", "Aman", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_AMAN"],
  ["paymob_forsa", "فرصة", "Forsa", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_FORSA"],
  ["paymob_contact", "كونتكت", "Contact", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_CONTACT"],
  ["paymob_premium", "بريميوم", "Premium", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_PREMIUM"],
  ["paymob_tru", "ترو", "TRU", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_TRU"],
  ["paymob_mogo", "موجو", "MOGO", "gateway", "bnpl", false, true, "PAYMOB_INTEGRATION_MOGO"],
  ["paymob_bank_installments", "تقسيط البنوك", "Bank installments", "gateway", "installments", false, true, "PAYMOB_INTEGRATION_BANK_INSTALLMENTS"],
  ["paymob_kiosk", "الدفع في منافذ الكشك (أمان / مصاري)", "Kiosk payment (Aman / Masary)", "gateway", "kiosk", false, false, "PAYMOB_INTEGRATION_KIOSK"],
  ["instapay", "إنستاباي", "InstaPay", "manual", "manual", true, false, null],
  ["vodafone_cash", "فودافون كاش (تحويل يدوي)", "Vodafone Cash (manual transfer)", "manual", "manual", true, false, null],
  ["international_transfer", "تحويل بنكي دولي", "International bank transfer", "manual", "manual", false, false, null],
];

export async function seed() {
  // permissions
  for (const [i, [area, key, ar, en]] of PERMISSIONS.entries()) {
    await db.insert(schema.permissions).values({ key, area, descAr: ar, descEn: en, sort: i })
      .onConflictDoUpdate({ target: schema.permissions.key, set: { area, descAr: ar, descEn: en, sort: i } });
  }
  // roles: system roles get their defaults the first time only; owner always gets everything
  for (const r of DEFAULT_ROLES) {
    const [existing] = await db.select().from(schema.roles).where(eq(schema.roles.key, r.key));
    let roleId = existing?.id;
    if (!existing) {
      const [row] = await db.insert(schema.roles).values({ key: r.key, nameAr: r.nameAr, nameEn: r.nameEn, isOwner: r.isOwner, isSystem: true }).returning();
      roleId = row.id;
      for (const p of r.perms) await db.insert(schema.rolePermissions).values({ roleId, permission: p }).onConflictDoNothing();
    } else if (r.isOwner) {
      for (const p of r.perms) await db.insert(schema.rolePermissions).values({ roleId: roleId!, permission: p }).onConflictDoNothing();
    }
  }

  // jobs v10 (one time): the booking role is called "the manager"; a name the clinic already changed is kept
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_roles_v10"));
    if (!mark) {
      await db.update(schema.roles).set({ nameAr: "المديرة" }).where(and(eq(schema.roles.key, "booking_staff"), eq(schema.roles.nameAr, "موظفة الحجز")));
      await db.update(schema.roles).set({ nameEn: "Manager" }).where(and(eq(schema.roles.key, "booking_staff"), eq(schema.roles.nameEn, "Booking staff")));
      // the manager can do what the confirmation job does; without it she could not add a confirmation staff member
      const [manager] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
      // and she may record a courtesy visit (no charge); each one is listed for the doctor with her name
      // and she sees the activity log, where every change carries the name and e-mail of who made it
      for (const permission of ["bookings.set_call_status", "bookings.complimentary", "audit.view"]) {
        if (manager) await db.insert(schema.rolePermissions).values({ roleId: manager.id, permission }).onConflictDoNothing();
      }
      await db.insert(schema.settings).values({ key: "migration_roles_v10", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }

  await db.insert(schema.visitTypes).values([
    { key: "regular", nameAr: "كشف عادي", nameEn: "Regular visit", sort: 1 },
    { key: "urgent", nameAr: "كشف مستعجل", nameEn: "Urgent visit", sort: 2 },
    { key: "emergency", nameAr: "طوارئ", nameEn: "Emergency", sort: 3 },
  ]).onConflictDoNothing();

  for (const b of BRANCHES) {
    const [existing] = await db.select().from(schema.branches).where(eq(schema.branches.slug, b.slug));
    if (existing) continue;
    const [row] = await db.insert(schema.branches).values({
      slug: b.slug, nameAr: b.nameAr, nameEn: b.nameEn, addressAr: b.addressAr, addressEn: b.addressEn,
      landmarksAr: b.landmarksAr, landmarksEn: b.landmarksEn, mapUrl: b.mapUrl, isOnline: b.isOnline, sort: b.sort,
    }).returning();
    await db.insert(schema.branchPrices).values([
      { branchId: row.id, visitType: "regular", price: b.prices.regular, offered: true },
      { branchId: row.id, visitType: "urgent", price: b.prices.urgent, offered: b.urgentOffered },
      { branchId: row.id, visitType: "emergency", price: b.slug === "fifth-settlement" ? 5000 : 4000, offered: true },
    ]);
    for (const d of b.days) for (const [s, e] of b.periods) {
      await db.insert(schema.scheduleTemplates).values({
        branchId: row.id, weekday: d, startTime: s, endTime: e, capacityRegular: b.cap[0], capacityUrgent: b.cap[1],
      });
    }
  }

  for (const [i, m] of METHODS.entries()) {
    const [key, ar, en, channel, group, enabled, instant, integrationEnv] = m;
    await db.insert(schema.paymentMethods).values({
      key, nameAr: ar, nameEn: en, channel, group, enabled, instant, integrationEnv, sort: i,
      onlineOnly: key === "international_transfer",
      instructionsAr: key === "international_transfer" ? "[placeholder] يضيف الدكتور بيانات الحساب البنكي الدولي (IBAN وSWIFT) من الإعدادات." : null,
      instructionsEn: key === "international_transfer" ? "[placeholder] The doctor adds the international bank account details (IBAN and SWIFT) from settings." : null,
    }).onConflictDoNothing();
  }

  for (const [key, value] of Object.entries(DEFAULTS)) {
    await db.insert(schema.settings).values({ key, value }).onConflictDoNothing();
  }
  // migrate the online consultation from fixed Thu/Fri periods to a flexible daily slot (Sat–Wed)
  {
    const [online] = await db.select().from(schema.branches).where(eq(schema.branches.slug, "online"));
    if (online) {
      const tpls = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.branchId, online.id));
      const isOldDefault = tpls.length > 0 && tpls.every((t) => (t.weekday === 4 || t.weekday === 5) && ["13:00", "18:00"].includes(t.startTime));
      if (isOldDefault) {
        for (const t of tpls) {
          const sess = await db.select().from(schema.sessions).where(eq(schema.sessions.templateId, t.id));
          for (const x of sess) {
            const [has] = await db.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, x.id)).limit(1);
            if (!has) await db.delete(schema.sessions).where(eq(schema.sessions.id, x.id));
          }
          const [left] = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.templateId, t.id)).limit(1);
          if (left) await db.update(schema.scheduleTemplates).set({ active: false }).where(eq(schema.scheduleTemplates.id, t.id));
          else await db.delete(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, t.id));
        }
        for (const d of [6, 0, 1, 2, 3]) {
          await db.insert(schema.scheduleTemplates).values({ branchId: online.id, weekday: d, startTime: ONLINE_START, endTime: ONLINE_END, capacityRegular: 13, capacityUrgent: 0 });
        }
        console.log("online consultation moved to a flexible daily slot (Sat–Wed)");
      }
    }
  }
  // remove the reference to the (now removed) public price list from the default FAQ text
  {
    const [faq] = await db.select().from(schema.contentBlocks).where(eq(schema.contentBlocks.key, "faq"));
    const oldOnlineAr = "ج: نعم، الاستشارة الأونلاين عبر زووم متاحة داخل مصر وخارجها، وتُعرض المواعيد بتوقيت القاهرة وبتوقيت جهازك.";
    const oldOnlineEn = "A: Yes. Online consultations are held on Zoom inside and outside Egypt. Times are shown in Cairo time and in your device's time.";
    if (faq && (faq.ar.includes(oldOnlineAr) || faq.en.includes(oldOnlineEn))) {
      faq.ar = faq.ar.replace(oldOnlineAr, "ج: نعم، الاستشارة الأونلاين عبر زووم متاحة داخل مصر وخارجها من السبت إلى الأربعاء. تختار اليوم المناسب، ثم يتواصل معك فريق العيادة لتحديد الساعة بالتنسيق مع الدكتور.");
      faq.en = faq.en.replace(oldOnlineEn, "A: Yes. Online consultations are held on Zoom inside and outside Egypt, Saturday to Wednesday. You choose the day, then the clinic team contacts you to set the exact time with the doctor.");
      await db.update(schema.contentBlocks).set({ ar: faq.ar, en: faq.en, updatedAt: new Date() }).where(eq(schema.contentBlocks.key, "faq"));
    }
    // urgent places are only offered once regular places are full (never "at any time")
    {
      const [f] = await db.select().from(schema.contentBlocks).where(eq(schema.contentBlocks.key, "faq"));
      if (f && (f.ar.includes("ج: عدد محدود من الأماكن في كل فترة يُحجز بسعر الكشف المستعجل، ويمكن اختياره عند امتلاء الكشف العادي أو في أي وقت.") || f.en.includes("A: Each period has a small number of places booked at the urgent price. You can choose it when regular places are full, or at any time."))) {
        await db.update(schema.contentBlocks).set({ ar: f.ar.replace("ج: عدد محدود من الأماكن في كل فترة يُحجز بسعر الكشف المستعجل، ويمكن اختياره عند امتلاء الكشف العادي أو في أي وقت.", "ج: عدد محدود من الأماكن في كل فترة يُحجز بسعر الكشف المستعجل، ويُتاح فقط عندما تمتلئ أماكن الكشف العادي في الفترة."), en: f.en.replace("A: Each period has a small number of places booked at the urgent price. You can choose it when regular places are full, or at any time.", "A: Each period has a small number of places booked at the urgent price. They open only once the regular places in that period are full."), updatedAt: new Date() }).where(eq(schema.contentBlocks.key, "faq"));
      }
    }
    // read again: the steps above may have changed the text, and writing an old copy would undo them
    const [fresh] = await db.select().from(schema.contentBlocks).where(eq(schema.contentBlocks.key, "faq"));
    if (fresh && fresh.ar.includes("معروضة دائمًا في صفحة الأسعار")) {
      await db.update(schema.contentBlocks).set({
        ar: fresh.ar.replace(/س: ما سعر الكشف[?؟]\nج: [^\n]*\n\n/, ""),
        en: fresh.en.replace(/Q: How much is a visit\?\nA: [^\n]*\n\n/, ""),
        updatedAt: new Date(),
      }).where(eq(schema.contentBlocks.key, "faq"));
    }
  }
  // business rules v2 (one time): new defaults for untouched settings, online urgent, new permissions for booking staff
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_rules_v2"));
    if (!mark) {
      const [pol] = await db.select().from(schema.settings).where(eq(schema.settings.key, "policy"));
      if (pol) {
        const v = { ...(pol.value as Record<string, unknown>) };
        if (v.rescheduleCutoffHours === 6) v.rescheduleCutoffHours = 48;
        if (v.cancelCutoffHours === 24) v.cancelCutoffHours = 168;
        if (v.urgentReleaseHours == null) v.urgentReleaseHours = 48;
        await db.update(schema.settings).set({ value: v }).where(eq(schema.settings.key, "policy"));
      }
      const [online] = await db.select().from(schema.branches).where(eq(schema.branches.slug, "online"));
      if (online) {
        await db.update(schema.branchPrices).set({ offered: true }).where(and(eq(schema.branchPrices.branchId, online.id), eq(schema.branchPrices.visitType, "urgent")));
        await db.update(schema.scheduleTemplates).set({ capacityUrgent: 2 }).where(and(eq(schema.scheduleTemplates.branchId, online.id), eq(schema.scheduleTemplates.capacityUrgent, 0)));
        await db.update(schema.sessions).set({ capacityUrgent: 2 }).where(and(eq(schema.sessions.branchId, online.id), eq(schema.sessions.capacityUrgent, 0), sql`${schema.sessions.startsAt} > now()`));
      }
      const [bs] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
      if (bs) for (const p of ["expenses.manage", "patients.followup"]) await db.insert(schema.rolePermissions).values({ roleId: bs.id, permission: p }).onConflictDoNothing();
      await db.insert(schema.settings).values({ key: "migration_rules_v2", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // rules v9 (one time): the clinic manager runs the whole schedule (fixed schedule, rest weeks, exceptions);
  // online places become groups with their own prices, taken from the current online prices and period sizes
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_rules_v9"));
    if (!mark) {
      const [bs] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
      if (bs) for (const p of ["schedule.manage", "schedule.manage_exceptions"]) await db.insert(schema.rolePermissions).values({ roleId: bs.id, permission: p }).onConflictDoNothing();
      const [seatsRow] = await db.select().from(schema.settings).where(eq(schema.settings.key, "onlineSeats"));
      if (!seatsRow) {
        const [op] = await db.select().from(schema.settings).where(eq(schema.settings.key, "onlinePricing"));
        const pr = { egypt: 3000, egyptianAbroad: 5000, foreignAbroad: 10000, urgentEgypt: 4000, ...((op?.value as object) ?? {}) } as Record<string, number>;
        const [online] = await db.select().from(schema.branches).where(eq(schema.branches.isOnline, true));
        const [t] = online ? await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, online.id), eq(schema.scheduleTemplates.active, true))).limit(1) : [];
        await db.insert(schema.settings).values({ key: "onlineSeats", value: {
          seats: { egyptian: 0, resident: t?.capacityRegular ?? 1, abroad: 0, foreign: 0, urgent: t?.capacityUrgent ?? 1 },
          prices: { egyptian: pr.egypt, resident: pr.egypt, abroad: pr.egyptianAbroad, foreign: pr.foreignAbroad, urgent: pr.urgentEgypt },
          releaseHours: 48, releaseTo: { urgent: true, abroad: true, foreign: true },
        } }).onConflictDoNothing();
      }
      await db.insert(schema.settings).values({ key: "migration_rules_v9", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // legal v9 (one time): terms and privacy with where the data is kept, consent to keeping it outside Egypt,
  // who is responsible for it, and the technology provider's role (wording approved by the owner)
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_legal_v9"));
    if (!mark) {
      for (const key of ["legal.terms", "legal.privacy"] as const) {
        const d = CONTENT_DEFAULTS[key];
        await db.insert(schema.contentBlocks).values({ key, ar: d.ar, en: d.en })
          .onConflictDoUpdate({ target: schema.contentBlocks.key, set: { ar: d.ar, en: d.en, version: sql`${schema.contentBlocks.version} + 1`, updatedAt: new Date() } });
      }
      await db.insert(schema.settings).values({ key: "migration_legal_v9", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // disclaimer v13 (one time): the site now carries awareness content (questions answered by the doctor), so the
  // "booking only" sentence gives way to the awareness wording. Only that sentence is replaced, so edits made in
  // the dashboard to the rest of the text stay.
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_disclaimer_v13"));
    if (!mark) {
      const [b] = await db.select().from(schema.contentBlocks).where(eq(schema.contentBlocks.key, "legal.disclaimer"));
      const oldAr = "هذا الموقع للحجز فقط ولا يقدم أي نصيحة أو تشخيص طبي، ولا يغني عن الكشف.";
      const oldEn = "This site is for booking only. It gives no medical advice or diagnosis and does not replace a consultation.";
      const firstPart = (t: string, heading: string) => t.split("\n\n## ")[0].replace(`${heading}\n`, "");
      if (b && (b.ar.includes(oldAr) || b.en.includes(oldEn))) {
        const d = CONTENT_DEFAULTS["legal.disclaimer"];
        await db.update(schema.contentBlocks).set({
          ar: b.ar.replace(oldAr, firstPart(d.ar, "## إخلاء المسؤولية الطبية")),
          en: b.en.replace(oldEn, firstPart(d.en, "## Medical disclaimer")),
          version: sql`${schema.contentBlocks.version} + 1`, updatedAt: new Date(),
        }).where(eq(schema.contentBlocks.key, "legal.disclaimer"));
      }
      await db.insert(schema.settings).values({ key: "migration_disclaimer_v13", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // private visit note (one time): the doctor job may keep its own private notes; the owner already holds everything
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_private_note"));
    if (!mark) {
      const [doc] = await db.select().from(schema.roles).where(eq(schema.roles.key, "doctor"));
      if (doc) await db.insert(schema.rolePermissions).values({ roleId: doc.id, permission: "visits.private_note" }).onConflictDoNothing();
      await db.insert(schema.settings).values({ key: "migration_private_note", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // visit forms (one time): booking staff can fill the form with patients who have no account
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_visit_forms"));
    if (!mark) {
      const [bs] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
      if (bs) await db.insert(schema.rolePermissions).values({ roleId: bs.id, permission: "forms.fill" }).onConflictDoNothing();
      await db.insert(schema.settings).values({ key: "migration_visit_forms", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // rules v3 (one time): booking staff may move past bookings and link/merge patient records
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_rules_v3"));
    if (!mark) {
      const [bs] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
      if (bs) for (const p of ["bookings.reschedule_past", "patients.link_account"]) await db.insert(schema.rolePermissions).values({ roleId: bs.id, permission: p }).onConflictDoNothing();
      await db.insert(schema.settings).values({ key: "migration_rules_v3", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // rules v4 (one time): emergency visits (recorded by staff only), new online urgent prices, online days Sat–Wed with 1 regular + 1 urgent
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_rules_v4"));
    if (!mark) {
      const all = await db.select().from(schema.branches);
      for (const b of all) await db.insert(schema.branchPrices).values({ branchId: b.id, visitType: "emergency", price: b.slug === "fifth-settlement" ? 5000 : 4000, offered: true }).onConflictDoNothing();
      const [op] = await db.select().from(schema.settings).where(eq(schema.settings.key, "onlinePricing"));
      if (op) await db.update(schema.settings).set({ value: { ...(op.value as object), urgentEgypt: 4000, urgentEgyptianAbroad: 6000, urgentForeignAbroad: 11000 } }).where(eq(schema.settings.key, "onlinePricing"));
      const online = all.find((b) => b.isOnline);
      if (online) {
        await db.update(schema.branchPrices).set({ offered: true }).where(and(eq(schema.branchPrices.branchId, online.id), eq(schema.branchPrices.visitType, "urgent")));
        const tpls = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, online.id), eq(schema.scheduleTemplates.active, true)));
        const st = tpls[0]?.startTime ?? "23:00", et = tpls[0]?.endTime ?? "23:59";
        for (const t of tpls) if (t.weekday === 4 || t.weekday === 5) await db.update(schema.scheduleTemplates).set({ active: false }).where(eq(schema.scheduleTemplates.id, t.id));
        for (const wd of [6, 0, 1, 2, 3]) {
          const t = tpls.find((x) => x.weekday === wd);
          if (t) await db.update(schema.scheduleTemplates).set({ capacityRegular: 1, capacityUrgent: 1 }).where(eq(schema.scheduleTemplates.id, t.id));
          else await db.insert(schema.scheduleTemplates).values({ branchId: online.id, weekday: wd, startTime: st, endTime: et, capacityRegular: 1, capacityUrgent: 1 });
        }
        await db.execute(sql`update sessions s set status = 'cancelled' from branches b where b.id = s.branch_id and s.branch_id = ${online.id} and s.starts_at > now()
          and extract(dow from s.date::date) in (4,5) and not exists (select 1 from bookings x where x.session_id = s.id and x.status in ('confirmed','pending_payment','awaiting_transfer'))`);
        // future online days not generated yet follow the templates; already generated ones get the new places
        await db.execute(sql`update sessions set capacity_regular = 1, capacity_urgent = 1 where branch_id = ${online.id} and starts_at > now() and extract(dow from date::date) in (6,0,1,2,3)`);
      }
      await db.insert(schema.settings).values({ key: "migration_rules_v4", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // online days v5 (one time): online consultations on Sunday and Tuesday 20:30–22:30 only. Every other online weekly
  // period (Thursday/Friday placeholders, the old late-night slot) is switched off. Upcoming periods nobody booked are
  // removed by the next schedule refresh; a booked one stays where it is, takes no new bookings, and staff move it.
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_online_days_v5"));
    if (!mark) {
      const [online] = await db.select().from(schema.branches).where(eq(schema.branches.isOnline, true));
      if (online) {
        const tpls = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.branchId, online.id));
        const ref = tpls.find((t) => t.active) ?? { capacityRegular: 1, capacityUrgent: 1 };
        const keep = (t: (typeof tpls)[number]) => t.active && ONLINE_DAYS.includes(t.weekday) && t.startTime.slice(0, 5) === ONLINE_START && t.endTime.slice(0, 5) === ONLINE_END && !t.validTo;
        for (const t of tpls) {
          if (!t.active || keep(t)) continue;
          await db.update(schema.scheduleTemplates).set({ active: false }).where(eq(schema.scheduleTemplates.id, t.id));
          // booked upcoming periods of a switched-off template: keep their bookings, stop new ones
          await db.execute(sql`update sessions s set
              capacity_regular = (select count(*) from bookings b where b.session_id = s.id and b.visit_type = 'regular' and b.status in ('confirmed','pending_payment','awaiting_transfer','needs_resolution')),
              capacity_urgent = (select count(*) from bookings b where b.session_id = s.id and b.visit_type = 'urgent' and b.status in ('confirmed','pending_payment','awaiting_transfer','needs_resolution'))
            where s.template_id = ${t.id} and s.starts_at > now() and exists (select 1 from bookings b where b.session_id = s.id)`);
        }
        for (const wd of ONLINE_DAYS) {
          if (tpls.some((t) => t.weekday === wd && keep(t))) continue;
          await db.insert(schema.scheduleTemplates).values({ branchId: online.id, weekday: wd, startTime: ONLINE_START, endTime: ONLINE_END, capacityRegular: ref.capacityRegular, capacityUrgent: ref.capacityUrgent });
        }
        console.log("online consultations: Sunday and Tuesday 20:30–22:30");
      }
      await db.insert(schema.settings).values({ key: "migration_online_days_v5", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // one time: "order of arrival" applies to clinic visits only, not online consultations
  {
    const [mark] = await db.select().from(schema.settings).where(eq(schema.settings.key, "migration_arrival_v1"));
    if (!mark) {
      await db.execute(sql`update content_blocks set ar = replace(ar, ${"ج: نعم، الدخول بأسبقية الحضور داخل الفترة المحجوزة."}, ${"ج: في العيادات نعم، الدخول بأسبقية الحضور داخل الفترة المحجوزة. أما الاستشارة الأونلاين فلها ساعة محددة يرسلها لك فريق العيادة."})`);
      await db.execute(sql`update content_blocks set ar = replace(ar, ${"وادفع أونلاين أو بالتحويل. الدخول بأسبقية الحضور داخل الفترة المحجوزة."}, ${"وادفع أونلاين أو بالتحويل. في العيادات الدخول بأسبقية الحضور داخل الفترة المحجوزة."})`);
      await db.execute(sql`update content_blocks set en = replace(en, ${"A: Yes. Entry is in order of arrival within the booked period."}, ${"A: At the clinics, yes: entry is in order of arrival within the booked period. Online consultations get a set time from the clinic team."})`);
      await db.execute(sql`update content_blocks set en = replace(en, ${"then pay online or by transfer. Entry is in order of arrival within the booked period."}, ${"then pay online or by transfer. At the clinics, entry is in order of arrival within the booked period."})`);
      await db.insert(schema.settings).values({ key: "migration_arrival_v1", value: { at: new Date().toISOString() } }).onConflictDoNothing();
    }
  }
  // add social links to an existing identity row (keeps any value the doctor already edited)
  {
    const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "identity"));
    if (row) {
      const v = { ...(row.value as Record<string, string>) };
      let changed = false;
      if (v.facebook === "https://www.facebook.com/share/18CLRz2fji/") { v.facebook = DEFAULTS.identity.facebook; changed = true; }
      for (const k of ["facebook2", "instagram", "youtube", "tiktok"] as const) if (!v[k]) { v[k] = DEFAULTS.identity[k]; changed = true; }
      if (changed) await db.update(schema.settings).set({ value: v }).where(eq(schema.settings.key, "identity"));
    }
  }
  for (const [key, v] of Object.entries(CONTENT_DEFAULTS)) {
    await db.insert(schema.contentBlocks).values({ key, ar: v.ar, en: v.en }).onConflictDoNothing();
  }
  // replace the untouched biography placeholder with the default text
  await db.update(schema.contentBlocks).set({ ar: CONTENT_DEFAULTS["about.bio"].ar, en: CONTENT_DEFAULTS["about.bio"].en, updatedAt: new Date() })
    .where(and(eq(schema.contentBlocks.key, "about.bio"), sql`${schema.contentBlocks.ar} like '[placeholder]%'`));

  // staff accounts (idempotent: never overwrites an existing user)
  const pw = process.env.SEED_INITIAL_PASSWORD;
  const staff: [string | undefined, string, string][] = [
    [process.env.SEED_OWNER_EMAIL, "owner", "د. محمد مغربي"],
    [process.env.SEED_BOOKING_EMAIL, "booking_staff", "يارا"],
    [process.env.SEED_CONFIRMATION_EMAIL, "confirmation_staff", "جنى"],
  ];
  for (const [email, roleKey, name] of staff) {
    if (!email) continue;
    const e = email.trim().toLowerCase();
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, e), eq(schema.users.kind, "staff")));
    if (exists) continue;
    const [role] = await db.select().from(schema.roles).where(eq(schema.roles.key, roleKey));
    const hash = pw ? await hashPassword(pw) : null;
    await db.insert(schema.users).values({
      kind: "staff", email: e, name, roleId: role.id, passwordHash: hash, initialPasswordHash: hash,
      mustChangePassword: true, emailVerifiedAt: new Date(),
    });
    console.log(`seeded staff user ${e} (${roleKey})`);
  }
  void and; void sql;
}

if (process.argv[1]?.includes("seed")) {
  seed().then(async () => { console.log("seed done"); await pg.end(); }).catch(async (e) => { console.error(e); await pg.end(); process.exit(1); });
}
