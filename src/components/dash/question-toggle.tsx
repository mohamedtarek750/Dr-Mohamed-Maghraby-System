"use client";
import { useLocale } from "next-intl";
import { useRun } from "./kit";
import * as S from "@/app/actions/staff";
import { L } from "@/lib/l";

/** One button per question: take it off the site, or put it back. */
export function QuestionToggle({ slug, hidden }: { slug: string; hidden: boolean }) {
  const locale = useLocale(); const { run, pending, view } = useRun();
  return (
    <div className="shrink-0 text-end">
      <button className={hidden ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"} disabled={pending} onClick={() => run(() => S.setQuestionHiddenAction(slug, !hidden))}>
        {hidden ? L(locale, "إظهار في الموقع", "Show on the site") : L(locale, "إخفاء من الموقع", "Hide from the site")}
      </button>
      {view}
    </div>
  );
}
