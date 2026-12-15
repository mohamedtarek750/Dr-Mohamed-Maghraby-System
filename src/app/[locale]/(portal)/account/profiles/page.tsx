import { redirect } from "next/navigation";

/** The list of patients now lives in the settings page. */
export default async function Profiles({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`${locale === "en" ? "/en" : ""}/account/settings#patients`);
}
