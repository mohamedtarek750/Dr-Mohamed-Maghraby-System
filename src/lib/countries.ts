/** ISO-3166 alpha-2 codes. Names are produced with Intl.DisplayNames in the viewer's language. */
export const COUNTRY_CODES = "EG SA AE KW QA BH OM JO LB SY IQ PS YE LY SD TN DZ MA MR SO DJ KM US GB CA AU NZ IE DE FR IT ES PT NL BE LU CH AT SE NO DK FI IS PL CZ SK HU RO BG GR CY MT HR SI RS BA ME MK AL UA BY RU MD LT LV EE GE AM AZ TR IR AF PK IN BD LK NP MV CN HK MO TW JP KR KP MN SG MY ID TH VN PH KH LA MM BN TL KZ UZ TM KG TJ ET ER KE UG TZ RW BI SS CD CG CF CM TD NE NG GH CI SN ML BF GN GW SL LR TG BJ GA GQ AO ZM ZW MW MZ MG MU SC ZA NA BW LS SZ CV ST BR AR CL PE CO VE EC BO PY UY GY SR MX GT HN SV NI CR PA CU DO HT JM TT BS BB BZ FJ PG".split(" ");

export function countryName(code: string, locale: string) {
  try { return new Intl.DisplayNames([locale === "ar" ? "ar" : "en"], { type: "region" }).of(code) ?? code; } catch { return code; }
}

export function sortedCountries(locale: string) {
  const rest = COUNTRY_CODES.filter((c) => c !== "EG").map((c) => ({ code: c, name: countryName(c, locale) })).sort((a, b) => a.name.localeCompare(b.name, locale));
  return [{ code: "EG", name: countryName("EG", locale) }, ...rest];
}
