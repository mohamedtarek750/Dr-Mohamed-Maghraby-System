import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

/**
 * One address for the live site. In production, a page opened on any other address (the old *.vercel.app links in
 * e-mails already sent, a deployment's own address) moves to the site's address (APP_URL), keeping its path.
 *
 * The staff address (STAFF_HOST, e.g. staff.example.com): opening it goes straight to the dashboard, and a dashboard
 * link opened on any other address moves there, so staff sign in at one place. The staff address shows the dashboard
 * only: any other page opened on it (the public pages, the patient sign-up and account) moves to the site's address,
 * so nobody takes the patient sign-up there for a way to join the team.
 *
 * Local runs and previews: nothing changes. Only pages move; API routes (payment callbacks) and files answer everywhere.
 */
const STAFF_HOST = (process.env.STAFF_HOST ?? "").trim().toLowerCase();
const LIVE = process.env.VERCEL_ENV === "production";
const SITE_HOST = (() => { try { return LIVE && process.env.APP_URL ? new URL(process.env.APP_URL).host.toLowerCase() : ""; } catch { return ""; } })();

const isDashboard = (pathname: string) => /^\/(en\/)?dashboard(\/|$)/.test(pathname);

export default function proxy(req: NextRequest) {
  if ((STAFF_HOST || SITE_HOST) && (req.method === "GET" || req.method === "HEAD")) {
    const host = (req.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
    const { pathname, search } = req.nextUrl;
    if (SITE_HOST && host !== SITE_HOST && host !== STAFF_HOST && !(STAFF_HOST && isDashboard(pathname)))
      return NextResponse.redirect(`https://${SITE_HOST}${pathname}${search}`, 308);
    if (!STAFF_HOST) return intl(req);
    const en = pathname === "/en" || pathname.startsWith("/en/");
    const rest = en ? pathname.slice(3) || "/" : pathname;
    if (host === STAFF_HOST) {
      if (rest === "/") return NextResponse.redirect(`https://${STAFF_HOST}${en ? "/en" : ""}/dashboard`, 307);
      if (SITE_HOST && !isDashboard(pathname)) return NextResponse.redirect(`https://${SITE_HOST}${pathname}${search}`, 307);
    } else if (isDashboard(pathname)) {
      return NextResponse.redirect(`https://${STAFF_HOST}${pathname}${search}`, 307);
    }
  }
  return intl(req);
}

export const config = {
  // everything except API routes, Next internals and static files
  matcher: ["/((?!api|_next|_vercel|brand|icons|.*\\..*).*)"],
};
