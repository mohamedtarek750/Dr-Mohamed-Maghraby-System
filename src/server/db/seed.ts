import { and, eq, sql } from "drizzle-orm";
import { db, schema, sql as pg } from "./index";
import { PERMISSIONS, DEFAULT_ROLES } from "../lib/permissions";
import { DEFAULTS } from "../services/settings";
import { CONTENT_DEFAULTS } from "./content-defaults";
import { hashPassword } from "../lib/crypto";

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
    days: [4, 5], periods: [["13:00", "15:00"], ["18:00", "20:00"]],
    prices: { regular: 5000, urgent: 0 }, urgentOffered: false, cap: [13, 0],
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

  await db.insert(schema.visitTypes).values([
    { key: "regular", nameAr: "كشف عادي", nameEn: "Regular visit", sort: 1 },
    { key: "urgent", nameAr: "كشف مستعجل", nameEn: "Urgent visit", sort: 2 },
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
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, e));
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
