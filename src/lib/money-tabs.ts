import type { Permission } from "@/server/lib/permissions";

/** The tabs of the «الفلوس» page, in order, and the permission each one needs. */
export const MONEY_TABS = [
  { key: "profit", perm: "reports.profit", ar: "الأرباح", en: "Profit" },
  { key: "revenue", perm: "reports.financial", ar: "الإيرادات", en: "Revenue" },
  { key: "expenses", perm: "expenses.manage", ar: "المصاريف والمرتبات", en: "Expenses & salaries" },
] as const satisfies readonly { key: string; perm: Permission; ar: string; en: string }[];

export type MoneyTab = (typeof MONEY_TABS)[number];

export const moneyTabsFor = (perms: Set<Permission>): MoneyTab[] => MONEY_TABS.filter((t) => perms.has(t.perm));
