"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Toggle, useSave } from "./ui";
import { setEmailPrefAction } from "@/app/actions/staff";
import { L } from "@/lib/l";

/** The automatic e-mails this person may receive; each switch is saved at once and is theirs alone. */
export function EmailChoices({ choices, offered }: { choices: { key: string; label: string; hint: string; on: boolean }[]; offered?: boolean }) {
  const locale = useLocale();
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(choices.map((c) => [c.key, c.on])));
  const { save, pending, view } = useSave();
  return (
    <div className="space-y-2 py-3">
      <p className="text-sm text-muted">{L(locale, "اختر ما يصلك على بريدك. الاختيار خاص بحسابك أنت ولا يغيّر ما يصل لغيرك.", "Choose what reaches your inbox. This is for your account only and changes nothing for anyone else.")}</p>
      {choices.map((c) => (
        <Toggle key={c.key} label={c.label} hint={c.hint} checked={on[c.key]} disabled={pending}
          onChange={(x) => { setOn((o) => ({ ...o, [c.key]: x })); save(() => setEmailPrefAction(c.key, x), undefined, L(locale, "تم الحفظ", "Saved")); }} />
      ))}
      {view}
      {offered && <p className="text-xs text-muted">{L(locale, "بعض هذه الرسائل أتاحها لك الطبيب، وتبقى مقفولة حتى تشغّلها. مواعيد التقارير وحدود التنبيهات يحددها الطبيب.", "The doctor made some of these available to you; they stay off until you switch them on. Report times and alert limits are set by the doctor.")}</p>}
      <p className="text-xs text-muted">{L(locale, "رموز الدخول ورسائل الأمان (تغيير كلمة المرور أو البريد) تصل دائمًا ولا يمكن إيقافها.", "Sign-in codes and security messages (password or e-mail changes) always arrive and cannot be switched off.")}</p>
    </div>
  );
}
