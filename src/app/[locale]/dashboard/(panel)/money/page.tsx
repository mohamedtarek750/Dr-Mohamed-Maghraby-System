import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { ProfitTab } from "@/components/dash/money/profit";
import { RevenueTab } from "@/components/dash/money/revenue";
import { ExpensesTab } from "@/components/dash/money/expenses";
import { MONEY_TABS, moneyTabsFor } from "@/lib/money-tabs";
import { L } from "@/lib/l";

type SP = { tab?: string; year?: string; view?: string; month?: string; from?: string; to?: string };

/** Profit, revenue and expenses on one page. Each person sees only the tabs their permissions give. */
export default async function Money({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SP> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, MONEY_TABS.map((t) => t.perm));
  const sp = await searchParams;
  const tabs = moneyTabsFor(v.perms);
  const tab = tabs.find((t) => t.key === sp.tab) ?? tabs[0];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "الفلوس", "Money")}</h1>
      {tabs.length > 1 && (
        <nav className="grid gap-1 rounded-2xl bg-white p-1 ring-1 ring-line dark:bg-ink/5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} aria-label={L(locale, "أقسام الفلوس", "Money sections")}>
          {tabs.map((t) => (
            <Link key={t.key} href={`/dashboard/money?tab=${t.key}`} aria-current={t.key === tab.key ? "page" : undefined}
              className={`btn btn-sm ${t.key === tab.key ? "bg-crimson text-white" : "btn-ghost"}`}>{L(locale, t.ar, t.en)}</Link>
          ))}
        </nav>
      )}
      {tabs.length === 1 && <p className="-mt-2 text-sm font-semibold text-muted">{L(locale, tab.ar, tab.en)}</p>}
      {tab.key === "profit" && <ProfitTab locale={locale} sp={sp} />}
      {tab.key === "revenue" && <RevenueTab locale={locale} sp={sp} v={v} />}
      {tab.key === "expenses" && <ExpensesTab locale={locale} />}
    </div>
  );
}
